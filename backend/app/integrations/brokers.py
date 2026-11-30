"""Zerodha (Kite Connect), Dhan (DhanHQ v2) and Groww (Trade API): login and holdings.

Each user brings their own app credentials. WealthOS only ever reads
holdings: no order is sent to any broker (trading here is paper only).

Kite Connect (kite.trade/docs/connect/v3)
    Login:  https://kite.zerodha.com/connect/login?v=3&api_key=…&redirect_params=…
            → redirect URL ?request_token=…   (redirect_params come back too)
    Token:  POST https://api.kite.trade/session/token  (form api_key, request_token,
            checksum = sha256(api_key + request_token + api_secret)), header X-Kite-Version: 3
    Data:   GET /portfolio/holdings, header "Authorization: token api_key:access_token"
    Expiry: 06:00 IST the next day.

DhanHQ v2 (docs.dhanhq.co)
    Consent: POST https://auth.dhan.co/app/generate-consent?client_id=…  (headers app_id, app_secret)
    Login:   https://auth.dhan.co/login/consentApp-login?consentAppId=…  → redirect URL ?tokenId=…
    Token:   POST https://auth.dhan.co/app/consumeApp-consent?tokenId=…  (headers app_id, app_secret)
    Data:    GET https://api.dhan.co/v2/holdings, header access-token
    Expiry:  the response's expiryTime (about 24 hours). A token generated on web.dhan.co can also be pasted.

Groww Trade API (groww.in/trade-api/docs)
    No browser redirect. Either paste an access token (expires 06:00 daily), or
    POST https://api.groww.in/v1/token/api/access with Authorization: Bearer <api key> and
    {"key_type": "approval", "checksum": sha256(secret + timestamp), "timestamp": …}
    once the key has been approved for the day on Groww Cloud.
    Data: GET https://api.groww.in/v1/holdings/user (Bearer token, X-API-VERSION: 1.0)
"""

from __future__ import annotations

import hashlib
import time
from datetime import datetime, time as dtime, timedelta, timezone
from urllib.parse import quote, urlencode
from zoneinfo import ZoneInfo

import httpx

IST = ZoneInfo("Asia/Kolkata")
TIMEOUT = 20.0


class BrokerAPIError(RuntimeError):
    """The broker refused or failed; the message is fit to show the user."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class TokenRejected(BrokerAPIError):
    """The access token is invalid or has expired."""


def _call(method: str, url: str, *, name: str, **kwargs) -> dict | list:
    try:
        with httpx.Client(timeout=TIMEOUT) as client:
            r = client.request(method, url, **kwargs)
    except httpx.HTTPError as exc:
        raise BrokerAPIError(f"{name} could not be reached ({type(exc).__name__}).") from exc
    try:
        body = r.json()
    except ValueError:
        body = {}
    if r.status_code in (401, 403):
        raise TokenRejected(_message(body) or f"{name} rejected the credentials ({r.status_code}).", r.status_code)
    if r.status_code >= 400:
        raise BrokerAPIError(_message(body) or f"{name} returned an error ({r.status_code}).", r.status_code)
    return body


def _message(body) -> str | None:
    if not isinstance(body, dict):
        return None
    for key in ("message", "errorMessage", "error_message", "detail", "error"):
        v = body.get(key)
        if isinstance(v, str) and v:
            return v
        if isinstance(v, dict) and isinstance(v.get("message"), str):
            return v["message"]
    return None


def six_am_ist_expiry(issued: datetime | None = None) -> datetime:
    """06:00 IST the next day (Zerodha and Groww tokens)."""
    issued = (issued or datetime.now(timezone.utc)).astimezone(IST)
    day = issued.date() if issued.time() < dtime(6, 0) else issued.date() + timedelta(days=1)
    return datetime.combine(day, dtime(6, 0), tzinfo=IST).astimezone(timezone.utc)


def _holding(symbol, quantity, average_price) -> dict | None:
    try:
        qty = float(quantity or 0)
    except (TypeError, ValueError):
        return None
    if not symbol or qty <= 0:
        return None
    sym = str(symbol).upper().removesuffix("-EQ").removesuffix("-BE")
    return {"symbol": sym, "quantity": qty, "average_price": float(average_price or 0)}


# --------------------------------------------------------------------------- Zerodha

class Kite:
    LOGIN = "https://kite.zerodha.com/connect/login"
    API = "https://api.kite.trade"
    NAME = "Zerodha"

    @classmethod
    def login_url(cls, api_key: str, state: str) -> str:
        # redirect_params is a URL-encoded query string handed back on the redirect.
        return cls.LOGIN + "?" + urlencode({"v": "3", "api_key": api_key,
                                            "redirect_params": urlencode({"state": state})})

    @classmethod
    def exchange(cls, api_key: str, api_secret: str, request_token: str) -> dict:
        checksum = hashlib.sha256((api_key + request_token + api_secret).encode()).hexdigest()
        body = _call("POST", f"{cls.API}/session/token", name=cls.NAME,
                     headers={"X-Kite-Version": "3"},
                     data={"api_key": api_key, "request_token": request_token, "checksum": checksum})
        data = body.get("data") if isinstance(body, dict) else None
        if not data or not data.get("access_token"):
            raise BrokerAPIError("Zerodha did not return an access token.")
        return {"access_token": data["access_token"], "reference": str(data.get("user_id") or "zerodha"),
                "name": data.get("user_name") or data.get("user_shortname"), "expires_at": six_am_ist_expiry()}

    @classmethod
    def holdings(cls, api_key: str, access_token: str) -> list[dict]:
        body = _call("GET", f"{cls.API}/portfolio/holdings", name=cls.NAME,
                     headers={"X-Kite-Version": "3", "Authorization": f"token {api_key}:{access_token}"})
        rows = body.get("data") if isinstance(body, dict) else None
        out = []
        for r in rows or []:
            if r.get("exchange") not in (None, "NSE", "BSE"):
                continue
            h = _holding(r.get("tradingsymbol"), (r.get("quantity") or 0) + (r.get("t1_quantity") or 0), r.get("average_price"))
            if h:
                out.append(h)
        return out


# --------------------------------------------------------------------------- Dhan

class Dhan:
    AUTH = "https://auth.dhan.co"
    API = "https://api.dhan.co/v2"
    NAME = "Dhan"

    @classmethod
    def generate_consent(cls, app_id: str, app_secret: str, client_id: str) -> str:
        body = _call("POST", f"{cls.AUTH}/app/generate-consent?client_id={quote(client_id)}", name=cls.NAME,
                     headers={"app_id": app_id, "app_secret": app_secret, "Accept": "application/json"})
        consent = body.get("consentAppId") if isinstance(body, dict) else None
        if not consent:
            raise BrokerAPIError(_message(body) or "Dhan did not start the login (no consent id).")
        return str(consent)

    @classmethod
    def login_url(cls, consent_app_id: str) -> str:
        return f"{cls.AUTH}/login/consentApp-login?consentAppId={quote(consent_app_id)}"

    @classmethod
    def consume(cls, app_id: str, app_secret: str, token_id: str) -> dict:
        body = _call("POST", f"{cls.AUTH}/app/consumeApp-consent?tokenId={quote(token_id)}", name=cls.NAME,
                     headers={"app_id": app_id, "app_secret": app_secret, "Accept": "application/json"})
        if not isinstance(body, dict) or not body.get("accessToken"):
            raise BrokerAPIError(_message(body) or "Dhan did not return an access token.")
        return {"access_token": body["accessToken"], "reference": str(body.get("dhanClientId") or "dhan"),
                "name": body.get("dhanClientName"), "expires_at": cls.expiry(body.get("expiryTime"))}

    @staticmethod
    def expiry(value) -> datetime:
        """Dhan's expiryTime is an IST wall-clock timestamp; default to 24 hours."""
        if isinstance(value, str) and value:
            try:
                dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
                return (dt if dt.tzinfo else dt.replace(tzinfo=IST)).astimezone(timezone.utc)
            except ValueError:
                pass
        return datetime.now(timezone.utc) + timedelta(hours=24)

    @classmethod
    def profile(cls, access_token: str) -> dict:
        body = _call("GET", f"{cls.API}/profile", name=cls.NAME,
                     headers={"access-token": access_token, "Accept": "application/json"})
        return body if isinstance(body, dict) else {}

    @classmethod
    def holdings(cls, access_token: str) -> list[dict]:
        body = _call("GET", f"{cls.API}/holdings", name=cls.NAME,
                     headers={"access-token": access_token, "Accept": "application/json"})
        rows = body if isinstance(body, list) else (body.get("data") if isinstance(body, dict) else None)
        out = []
        for r in rows or []:
            if r.get("exchange") not in (None, "NSE", "BSE", "ALL"):
                continue
            h = _holding(r.get("tradingSymbol"), r.get("totalQty"), r.get("avgCostPrice"))
            if h:
                out.append(h)
        return out


# --------------------------------------------------------------------------- Groww

class Groww:
    API = "https://api.groww.in/v1"
    NAME = "Groww"

    @classmethod
    def access_token(cls, api_key: str, api_secret: str) -> dict:
        timestamp = str(int(time.time()))
        checksum = hashlib.sha256((api_secret + timestamp).encode()).hexdigest()
        body = _call("POST", f"{cls.API}/token/api/access", name=cls.NAME,
                     headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json",
                              "Accept": "application/json"},
                     json={"key_type": "approval", "checksum": checksum, "timestamp": timestamp})
        token = body.get("token") if isinstance(body, dict) else None
        if not token:
            raise BrokerAPIError(_message(body) or "Groww did not return a token. Approve the key for today on "
                                                   "Groww Cloud's API keys page, then try again.")
        expiry = body.get("expiry")
        expires = six_am_ist_expiry()
        if isinstance(expiry, str):
            try:
                dt = datetime.fromisoformat(expiry)
                expires = (dt if dt.tzinfo else dt.replace(tzinfo=IST)).astimezone(timezone.utc)
            except ValueError:
                pass
        return {"access_token": token, "reference": "groww", "name": body.get("sessionName"), "expires_at": expires}

    @classmethod
    def holdings(cls, access_token: str) -> list[dict]:
        body = _call("GET", f"{cls.API}/holdings/user", name=cls.NAME,
                     headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json",
                              "X-API-VERSION": "1.0"})
        payload = body.get("payload") if isinstance(body, dict) else None
        rows = payload.get("holdings") if isinstance(payload, dict) else None
        out = []
        for r in rows or []:
            h = _holding(r.get("trading_symbol"), r.get("quantity"), r.get("average_price"))
            if h:
                out.append(h)
        return out
