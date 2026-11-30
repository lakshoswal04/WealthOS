"""Connecting Zerodha, Dhan and Groww (Upstox lives in broker_service).

Each user saves their own app credentials (encrypted with `core.secrets`) and
logs in; the resulting access token is stored encrypted on a `LinkedAccount`
and used only to read holdings. No order ever reaches a broker.

* Zerodha: the Kite login redirects back with a `request_token`; our signed,
  one-time `state` rides along in Kite's `redirect_params`.
* Dhan: a consent is generated server-side, the user logs in on Dhan, and Dhan
  redirects back with a `tokenId`. Dhan sends no state, so each user registers
  a redirect URL carrying a signed reference to their account, and the
  callback also requires a pending consent started in the last ten minutes.
  A 24-hour token generated on web.dhan.co can be pasted instead.
* Groww: no redirect. Paste an access token, or save an API key and secret
  and generate the day's token after approving the key on Groww Cloud.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets as pysecrets
from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.secrets import TokenDecryptionError, decrypt_secret, encrypt_secret
from app.integrations.brokers import BrokerAPIError, Dhan, Groww, Kite, TokenRejected, six_am_ist_expiry
from app.models import BrokerCredential, LinkedAccount, User
from app.models.enums import LinkedAccountStatus

PENDING_TTL = timedelta(minutes=10)

PROVIDERS: dict[str, dict] = {
    "zerodha": {
        "name": "Zerodha", "login": "redirect", "token_paste": False, "needs_client_id": False,
        "console_url": "https://developers.kite.trade/apps",
        "docs_url": "https://kite.trade/docs/connect/v3/",
        "note": "Needs a Zerodha account with TOTP turned on. Create a Kite Connect app on the developer console.",
    },
    "dhan": {
        "name": "Dhan", "login": "redirect", "token_paste": True, "needs_client_id": True,
        "console_url": "https://web.dhan.co/",
        "docs_url": "https://dhanhq.co/docs/v2/",
        "note": "Trading APIs, including holdings, are free for Dhan users; market-data APIs are a paid add-on.",
    },
    "groww": {
        "name": "Groww", "login": "key", "token_paste": True, "needs_client_id": False,
        "console_url": "https://groww.in/trade-api/api-keys",
        "docs_url": "https://groww.in/trade-api/docs",
        "note": "Needs an active Groww Trade API subscription. Groww has no login redirect: paste a token or use a key.",
    },
}


class BrokerSetupError(ValueError):
    """A step the user can fix, with a message fit to show them."""


def _check(broker: str) -> dict:
    if broker not in PROVIDERS:
        raise BrokerSetupError("Unknown broker.")
    return PROVIDERS[broker]


def _api_base() -> str:
    return settings.upstox_redirect_uri.rsplit("/api/v1/", 1)[0]


def _ref(user_id: int) -> str:
    sig = hmac.new(settings.jwt_secret_key.encode(), f"dhan-redirect:{user_id}".encode(), hashlib.sha256).hexdigest()[:24]
    return f"{user_id}-{sig}"


def redirect_uri(broker: str, user: User | None = None) -> str | None:
    if broker == "zerodha":
        return f"{_api_base()}/api/v1/brokers/zerodha/callback"
    if broker == "dhan" and user is not None:
        return f"{_api_base()}/api/v1/brokers/dhan/callback/{_ref(user.id)}"
    return None


def user_for_ref(db: Session, ref: str) -> User | None:
    try:
        user_id = int(ref.split("-", 1)[0])
    except ValueError:
        return None
    if not hmac.compare_digest(_ref(user_id), ref):
        return None
    return db.get(User, user_id)


# --------------------------------------------------------------------------- credentials

def _credential(db: Session, user: User, broker: str) -> BrokerCredential | None:
    return db.scalar(select(BrokerCredential).where(BrokerCredential.user_id == user.id, BrokerCredential.broker == broker))


def _secrets(row: BrokerCredential) -> tuple[str, str, str | None]:
    try:
        return (decrypt_secret(row.api_key_encrypted), decrypt_secret(row.api_secret_encrypted or ""),
                decrypt_secret(row.client_id_encrypted) if row.client_id_encrypted else None)
    except TokenDecryptionError as exc:
        raise BrokerSetupError("Your saved key can no longer be read; save it again.") from exc


def save_credentials(db: Session, user: User, broker: str, api_key: str, api_secret: str,
                     client_id: str | None = None) -> dict:
    spec = _check(broker)
    api_key, api_secret, client_id = (api_key or "").strip(), (api_secret or "").strip(), (client_id or "").strip()
    if not 6 <= len(api_key) <= 512:
        raise BrokerSetupError(f"That API key looks wrong: copy it again from your {spec['name']} app.")
    if not 6 <= len(api_secret) <= 512:
        raise BrokerSetupError(f"That API secret looks wrong: copy it again from your {spec['name']} app.")
    if spec["needs_client_id"] and not 4 <= len(client_id) <= 32:
        raise BrokerSetupError("Enter your Dhan client ID (shown on web.dhan.co under your profile).")
    row = _credential(db, user, broker)
    if row is None:
        row = BrokerCredential(user_id=user.id, broker=broker)
        db.add(row)
    row.api_key_encrypted = encrypt_secret(api_key)
    row.api_secret_encrypted = encrypt_secret(api_secret)
    row.client_id_encrypted = encrypt_secret(client_id) if client_id else None
    row.api_key_hint = api_key[-4:]
    row.oauth_nonce, row.oauth_nonce_expires_at = None, None
    db.commit()
    return status(db, user, broker)


# --------------------------------------------------------------------------- login

def _audience(broker: str) -> str:
    return f"wealthos:{broker}-login"


def begin_login(db: Session, user: User, broker: str) -> dict:
    """Zerodha and Dhan: the URL to send the browser to. Groww: today's token, generated now."""
    _check(broker)
    row = _credential(db, user, broker)
    if row is None:
        raise BrokerSetupError("Save your API key and secret first.")
    api_key, api_secret, client_id = _secrets(row)
    expires = datetime.now(timezone.utc) + PENDING_TTL

    if broker == "zerodha":
        nonce = pysecrets.token_urlsafe(24)
        row.oauth_nonce, row.oauth_nonce_expires_at = nonce, expires
        db.commit()
        state = jwt.encode({"sub": str(user.id), "nonce": nonce, "aud": _audience(broker), "exp": expires},
                           settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
        return {"authorization_url": Kite.login_url(api_key, state), "redirect_uri": redirect_uri(broker)}

    if broker == "dhan":
        try:
            consent = Dhan.generate_consent(api_key, api_secret, client_id or "")
        except BrokerAPIError as exc:
            raise BrokerSetupError(f"Dhan refused to start the login: {exc}") from exc
        row.oauth_nonce, row.oauth_nonce_expires_at = consent[:64], expires
        db.commit()
        return {"authorization_url": Dhan.login_url(consent), "redirect_uri": redirect_uri(broker, user)}

    try:
        result = Groww.access_token(api_key, api_secret)
    except BrokerAPIError as exc:
        raise BrokerSetupError(f"Groww did not issue today's token: {exc}. Approve the key for today on Groww "
                               "Cloud's API keys page, or paste an access token instead.") from exc
    _store(db, user, broker, result)
    return {"connected": True, **status(db, user, broker)}


def complete_zerodha(db: Session, state: str, request_token: str) -> User:
    try:
        claims = jwt.decode(state, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm],
                            audience=_audience("zerodha"))
        user_id, nonce = int(claims["sub"]), str(claims["nonce"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise BrokerSetupError("This login link is invalid or has expired. Start the Zerodha login again.") from exc
    user = db.get(User, user_id)
    row = _credential(db, user, "zerodha") if user else None
    _take_pending(db, row, nonce, "Zerodha")
    api_key, api_secret, _ = _secrets(row)
    try:
        result = Kite.exchange(api_key, api_secret, request_token)
    except BrokerAPIError as exc:
        raise BrokerSetupError(f"Zerodha refused the login: {exc}") from exc
    _store(db, user, "zerodha", result)
    return user


def complete_dhan(db: Session, ref: str, token_id: str) -> User:
    user = user_for_ref(db, ref)
    row = _credential(db, user, "dhan") if user else None
    if row is None or not row.oauth_nonce:
        raise BrokerSetupError("No Dhan login was started for this account. Start it again from WealthOS.")
    _take_pending(db, row, row.oauth_nonce, "Dhan")
    api_key, api_secret, _ = _secrets(row)
    try:
        result = Dhan.consume(api_key, api_secret, token_id)
    except BrokerAPIError as exc:
        raise BrokerSetupError(f"Dhan refused the login: {exc}") from exc
    _store(db, user, "dhan", result)
    return user


def _take_pending(db: Session, row: BrokerCredential | None, nonce: str, name: str) -> None:
    now = datetime.now(timezone.utc)
    if (row is None or not row.oauth_nonce or not pysecrets.compare_digest(row.oauth_nonce, nonce)
            or row.oauth_nonce_expires_at is None or row.oauth_nonce_expires_at < now):
        raise BrokerSetupError(f"This login was already used or has expired. Start the {name} login again.")
    row.oauth_nonce, row.oauth_nonce_expires_at = None, None
    db.commit()


def save_token(db: Session, user: User, broker: str, token: str) -> dict:
    """Dhan and Groww: a token the user generated on the broker's site."""
    spec = _check(broker)
    if not spec["token_paste"]:
        raise BrokerSetupError(f"{spec['name']} connects through its login page, not a pasted token.")
    token = (token or "").strip()
    if not 20 <= len(token) <= 4096:
        raise BrokerSetupError("That token looks wrong: copy the whole access token again.")
    try:
        if broker == "dhan":
            profile = Dhan.profile(token)
            result = {"access_token": token, "reference": str(profile.get("dhanClientId") or "dhan"),
                      "name": profile.get("dhanClientName") or profile.get("dhanClientId"),
                      "expires_at": Dhan.expiry(profile.get("tokenValidity"))}
        else:
            Groww.holdings(token)                      # a cheap call that proves the token works
            result = {"access_token": token, "reference": "groww", "name": None, "expires_at": six_am_ist_expiry()}
    except TokenRejected as exc:
        raise BrokerSetupError(f"{spec['name']} rejected that token; generate a fresh one.") from exc
    except BrokerAPIError as exc:
        raise BrokerSetupError(f"{spec['name']} could not check the token: {exc}") from exc
    _store(db, user, broker, result)
    return status(db, user, broker)


def _store(db: Session, user: User, broker: str, result: dict) -> LinkedAccount:
    reference = str(result.get("reference") or broker)[:64]
    account = linked_account(db, user, broker)
    if account is None:
        account = LinkedAccount(user_id=user.id, provider=broker, account_reference=reference)
        db.add(account)
    account.account_reference = reference
    name = PROVIDERS[broker]["name"]
    account.display_name = f"{name} · {result.get('name') or reference}"[:120]
    account.status = LinkedAccountStatus.ACTIVE
    account.access_token_encrypted = encrypt_secret(result["access_token"])
    account.refresh_token_encrypted = None
    account.token_expires_at = result["expires_at"]
    account.is_simulated = False
    account.last_sync_error = None
    db.commit()
    return account


# --------------------------------------------------------------------------- state

def linked_account(db: Session, user: User, broker: str) -> LinkedAccount | None:
    return db.scalar(select(LinkedAccount).where(LinkedAccount.user_id == user.id, LinkedAccount.provider == broker)
                     .order_by(LinkedAccount.id.desc()))


def access_token(db: Session, user: User, broker: str) -> tuple[str | None, str]:
    account = linked_account(db, user, broker)
    if account is None or account.status == LinkedAccountStatus.DISCONNECTED:
        return None, "no_credentials" if _credential(db, user, broker) is None else "not_connected"
    if (account.status in (LinkedAccountStatus.EXPIRED, LinkedAccountStatus.REVOKED)
            or account.token_expires_at is None or account.token_expires_at <= datetime.now(timezone.utc)
            or not account.access_token_encrypted):
        return None, "expired"
    try:
        return decrypt_secret(account.access_token_encrypted), "connected"
    except TokenDecryptionError:
        return None, "expired"


def status(db: Session, user: User, broker: str) -> dict:
    spec = _check(broker)
    cred = _credential(db, user, broker)
    account = linked_account(db, user, broker)
    _, state = access_token(db, user, broker)
    return {
        "broker": broker, "name": spec["name"], "supported": True,
        "credentials_saved": cred is not None,
        "api_key_hint": cred.api_key_hint if cred else None,
        "state": state,
        "display_name": account.display_name if account else None,
        "token_expires_at": account.token_expires_at.isoformat() if account and account.token_expires_at else None,
        "last_successful_sync_at": (account.last_successful_sync_at.isoformat()
                                    if account and account.last_successful_sync_at else None),
        "redirect_uri": redirect_uri(broker, user),
        "login": spec["login"], "token_paste": spec["token_paste"], "needs_client_id": spec["needs_client_id"],
        "console_url": spec["console_url"], "docs_url": spec["docs_url"], "setup_note": spec["note"],
        "places_orders": False,
    }


def disconnect(db: Session, user: User, broker: str, forget_credentials: bool = False) -> dict:
    _check(broker)
    account = linked_account(db, user, broker)
    if account is not None:
        account.status = LinkedAccountStatus.DISCONNECTED
        account.access_token_encrypted = None
        account.token_expires_at = None
    if forget_credentials:
        cred = _credential(db, user, broker)
        if cred is not None:
            db.delete(cred)
    db.commit()
    return status(db, user, broker)


# --------------------------------------------------------------------------- holdings

class _HoldingsAdapter:
    """The two calls `linking_service.sync_account` makes, backed by one broker."""

    def __init__(self, fetch) -> None:
        self._fetch = fetch
        self._cache: dict[str, dict] = {}

    def holdings(self, token: str) -> dict:
        from app.services.broker_sandbox import ProviderUnavailable, TokenExpired

        if token not in self._cache:
            try:
                rows = self._fetch(token)
            except TokenRejected as exc:
                raise TokenExpired(str(exc)) from exc
            except BrokerAPIError as exc:
                raise ProviderUnavailable(str(exc)) from exc
            self._cache[token] = {"holdings": rows, "partial": False}
        return self._cache[token]

    def transactions(self, token: str, since=None) -> dict:
        return {"transactions": []}


def sync_holdings(db: Session, user: User, broker: str) -> dict:
    from app.services import linking_service, market_seed

    spec = _check(broker)
    account = linked_account(db, user, broker)
    token, state = access_token(db, user, broker)
    if account is None or state != "connected" or token is None:
        raise BrokerSetupError(f"Log in to {spec['name']} first; your session is not active.")
    if broker == "zerodha":
        api_key = _secrets(_credential(db, user, broker))[0]
        adapter = _HoldingsAdapter(lambda t: Kite.holdings(api_key, t))
    elif broker == "dhan":
        adapter = _HoldingsAdapter(Dhan.holdings)
    else:
        adapter = _HoldingsAdapter(Groww.holdings)
    try:
        symbols = [h["symbol"] for h in adapter.holdings(token)["holdings"]]
    except Exception:  # noqa: BLE001 - the sync run below records the failure
        symbols = []
    market_seed.ensure_assets(db, symbols)
    result = linking_service.sync_account(db, user, account.id, trigger="manual", broker=adapter)
    if result and result["run"]["error_kind"] == "token_expired":
        account.status = LinkedAccountStatus.EXPIRED
        db.commit()
    return result
