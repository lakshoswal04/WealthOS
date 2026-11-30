"""The account menu: preferences, notifications, AI memory, broker APIs."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from urllib.parse import quote_plus

from fastapi.responses import RedirectResponse

from app.api.deps import CurrentUser, SessionUser, DbSession
from app.core.config import settings
from app.core.security import hash_password, verify_password
from app.models import Memory
from app.services import token_service
from app.services import account_service as acct
from app.services import broker_service
from app.services import broker_connect_service as connect

router = APIRouter(prefix="/me", tags=["account"])


def _guard(call):
    try:
        return call()
    except acct.AccountError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


class SettingsPatch(BaseModel):
    preferences: dict[str, Any] | None = None
    notifications: dict[str, bool] | None = None


class MemoryIn(BaseModel):
    section: str = Field(min_length=1, max_length=24)
    text: str = Field(min_length=1, max_length=280)


class MemorySwitch(BaseModel):
    paused: bool


@router.get("/prompt-book")
def prompt_book(user: CurrentUser, lang: str = "en") -> dict:
    from app.content.prompt_book import book

    return book(lang)


@router.get("/settings")
def get_settings(user: CurrentUser, db: DbSession) -> dict:
    return acct.settings_dict(acct.settings_row(db, user))


@router.patch("/settings")
def patch_settings(payload: SettingsPatch, user: CurrentUser, db: DbSession) -> dict:
    return _guard(lambda: acct.update_settings(db, user, payload.preferences, payload.notifications))


@router.get("/memory")
def get_memory(user: CurrentUser, db: DbSession) -> dict:
    return {"paused": acct.settings_row(db, user).memory_paused, "sections": acct.MEMORY_SECTIONS,
            "memories": [acct.memory_dict(m) for m in acct.memories(db, user)]}


@router.post("/memory", status_code=status.HTTP_201_CREATED)
def add_memory(payload: MemoryIn, user: CurrentUser, db: DbSession) -> dict:
    return acct.memory_dict(_guard(lambda: acct.add_memory(db, user, payload.section, payload.text)))


@router.delete("/memory/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_memory(memory_id: int, user: CurrentUser, db: DbSession) -> None:
    row = db.scalar(select(Memory).where(Memory.id == memory_id, Memory.user_id == user.id))
    if row is None:
        raise HTTPException(status_code=404, detail="Memory not found")
    db.delete(row)
    db.commit()


@router.put("/memory/state")
def memory_state(payload: MemorySwitch, user: CurrentUser, db: DbSession) -> dict:
    row = acct.settings_row(db, user)
    row.memory_paused = payload.paused
    db.commit()
    return {"paused": row.memory_paused}


# --------------------------------------------------------------------------
# Brokers (Upstox): app credentials, OAuth login, holdings sync
# --------------------------------------------------------------------------

class UpstoxAppIn(BaseModel):
    api_key: str = Field(min_length=1, max_length=256)
    api_secret: str = Field(min_length=1, max_length=256)


def _broker_guard(call):
    try:
        return call()
    except broker_service.BrokerSetupError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@router.get("/brokers")
def list_brokers(user: CurrentUser, db: DbSession) -> dict:
    return {"brokers": broker_service.brokers(db, user),
            "note": "API keys, secrets and access tokens are encrypted at rest and never shown again. "
                    "WealthOS only reads holdings (and, with Upstox, market data); every order stays on paper."}


@router.put("/brokers/upstox")
def save_upstox(payload: UpstoxAppIn, user: SessionUser, db: DbSession) -> dict:
    return _broker_guard(lambda: broker_service.save_app_credentials(db, user, payload.api_key, payload.api_secret))


@router.post("/brokers/upstox/login")
def upstox_login(user: SessionUser, db: DbSession) -> dict:
    """The Upstox authorise URL for this user; the browser goes there next."""
    return _broker_guard(lambda: broker_service.begin_login(db, user))


@router.post("/brokers/upstox/sync")
def upstox_sync(user: SessionUser, db: DbSession) -> dict:
    """Import real Upstox holdings into Portfolio → Analysis."""
    return _broker_guard(lambda: broker_service.sync_holdings(db, user))


@router.delete("/brokers/upstox")
def upstox_disconnect(user: SessionUser, db: DbSession, forget: bool = False) -> dict:
    return broker_service.disconnect(db, user, forget_credentials=forget)


# Zerodha, Dhan and Groww ------------------------------------------------------

OtherBroker = Literal["zerodha", "dhan", "groww"]


class BrokerAppIn(BaseModel):
    api_key: str = Field(min_length=1, max_length=512)
    api_secret: str = Field(min_length=1, max_length=512)
    client_id: str | None = Field(default=None, max_length=64)


class BrokerTokenIn(BaseModel):
    access_token: str = Field(min_length=1, max_length=4096)


def _connect_guard(call):
    try:
        return call()
    except connect.BrokerSetupError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@router.put("/brokers/{broker}")
def save_broker(broker: OtherBroker, payload: BrokerAppIn, user: SessionUser, db: DbSession) -> dict:
    return _connect_guard(lambda: connect.save_credentials(db, user, broker, payload.api_key, payload.api_secret,
                                                           payload.client_id))


@router.post("/brokers/{broker}/login")
def broker_login(broker: OtherBroker, user: SessionUser, db: DbSession) -> dict:
    """Zerodha and Dhan: the URL the browser goes to next. Groww: generates today's token directly."""
    return _connect_guard(lambda: connect.begin_login(db, user, broker))


@router.post("/brokers/{broker}/token")
def broker_token(broker: OtherBroker, payload: BrokerTokenIn, user: SessionUser, db: DbSession) -> dict:
    """Dhan and Groww: save an access token generated on the broker's site."""
    return _connect_guard(lambda: connect.save_token(db, user, broker, payload.access_token))


@router.post("/brokers/{broker}/sync")
def broker_sync(broker: OtherBroker, user: SessionUser, db: DbSession) -> dict:
    return _connect_guard(lambda: connect.sync_holdings(db, user, broker))


@router.delete("/brokers/{broker}")
def broker_disconnect(broker: OtherBroker, user: SessionUser, db: DbSession, forget: bool = False) -> dict:
    return connect.disconnect(db, user, broker, forget_credentials=forget)


# --------------------------------------------------------------------------
# Personal access tokens (for the WealthOS MCP server and similar tools)
# --------------------------------------------------------------------------

class TokenIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)


@router.get("/tokens")
def list_tokens(user: SessionUser, db: DbSession) -> dict:
    return {"tokens": token_service.list_tokens(db, user)}


@router.post("/tokens", status_code=status.HTTP_201_CREATED)
def create_token(payload: TokenIn, user: SessionUser, db: DbSession) -> dict:
    """The token is in this response only; store it now."""
    try:
        return token_service.create(db, user, payload.name)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@router.delete("/tokens/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_token(token_id: int, user: SessionUser, db: DbSession) -> None:
    if not token_service.revoke(db, user, token_id):
        raise HTTPException(status_code=404, detail="No such token.")


# --------------------------------------------------------------------------
# Account
# --------------------------------------------------------------------------

class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


class AccountDelete(BaseModel):
    password: str = Field(min_length=1, max_length=256)


@router.post("/password")
def change_password(payload: PasswordChange, user: SessionUser, db: DbSession) -> dict:
    if not verify_password(payload.current_password, user.hashed_password):
        raise HTTPException(status_code=403, detail="The current password is wrong.")
    user.hashed_password = hash_password(payload.new_password)
    db.commit()
    return {"changed": True}


@router.post("/delete")
def delete_account(payload: AccountDelete, user: SessionUser, db: DbSession) -> dict:
    """Delete the account and everything it owns (cascades). Irreversible."""
    if not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=403, detail="The password is wrong.")
    db.delete(user)
    db.commit()
    return {"deleted": True}


# --------------------------------------------------------------------------
# The Upstox redirect target (public: the signed `state` authenticates it)
# --------------------------------------------------------------------------

callback_router = APIRouter(tags=["account"])


def _back(broker: str, ok: bool, message: str | None = None) -> RedirectResponse:
    target = settings.frontend_url.rstrip("/") + "/settings/brokers"
    query = f"?broker={broker}&status={'connected' if ok else 'error'}"
    if message:
        query += f"&message={quote_plus(message)}"
    return RedirectResponse(target + query, status_code=303)


@callback_router.get("/brokers/zerodha/callback")
def zerodha_callback(db: DbSession, request_token: str | None = None, state: str | None = None,
                     status: str | None = None) -> RedirectResponse:
    """Kite returns `request_token`, and our `state` through `redirect_params`."""
    if not request_token or not state:
        return _back("zerodha", False, "Zerodha did not return a login token." if status != "cancelled" else "The Zerodha login was cancelled.")
    try:
        connect.complete_zerodha(db, state, request_token)
    except connect.BrokerSetupError as exc:
        return _back("zerodha", False, str(exc))
    return _back("zerodha", True)


@callback_router.get("/brokers/dhan/callback/{ref}")
def dhan_callback(ref: str, db: DbSession, tokenId: str | None = None) -> RedirectResponse:  # noqa: N803 - Dhan's name
    """Dhan returns `tokenId` on the redirect URL each user registered (it carries a signed account reference)."""
    if not tokenId:
        return _back("dhan", False, "Dhan did not return a login token.")
    try:
        connect.complete_dhan(db, ref, tokenId)
    except connect.BrokerSetupError as exc:
        return _back("dhan", False, str(exc))
    return _back("dhan", True)


@callback_router.get("/brokers/upstox/callback")
def upstox_callback(db: DbSession, code: str | None = None, state: str | None = None,
                    error: str | None = None) -> RedirectResponse:
    target = settings.frontend_url.rstrip("/") + "/settings/brokers"
    if error or not code or not state:
        message = error or "Upstox did not return a login code."
        return RedirectResponse(f"{target}?upstox=error&message={quote_plus(message)}", status_code=303)
    try:
        broker_service.complete_login(db, state, code)
    except broker_service.BrokerSetupError as exc:
        return RedirectResponse(f"{target}?upstox=error&message={quote_plus(str(exc))}", status_code=303)
    return RedirectResponse(f"{target}?upstox=connected", status_code=303)
