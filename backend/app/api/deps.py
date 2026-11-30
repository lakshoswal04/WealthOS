"""Shared FastAPI dependencies."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import User
from app.services import token_service
from app.services.market_data import Feed, feed_for

bearer_scheme = HTTPBearer(auto_error=False)

DbSession = Annotated[Session, Depends(get_db)]

CREDENTIALS_ERROR = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Could not validate credentials",
    headers={"WWW-Authenticate": "Bearer"},
)


def get_current_user(
    request: Request,
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> User:
    """Resolve the authenticated user, or reject the request.

    Every protected endpoint depends on this and then scopes its queries by
    ``user.id``. That is the single mechanism preventing one account from
    reading another's portfolio.

    Accepts a sign-in token (JWT) or a personal access token (``wos_…``).
    Routes that must not be reachable with the latter use ``SessionUser``.
    """
    if credentials is None or not credentials.credentials:
        raise CREDENTIALS_ERROR

    if token_service.is_token(credentials.credentials):
        user = token_service.user_for(db, credentials.credentials)
        if user is None:
            raise CREDENTIALS_ERROR
        if not user.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")
        request.state.via_api_token = True
        return user

    payload = decode_access_token(credentials.credentials)
    if payload is None:
        raise CREDENTIALS_ERROR

    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise CREDENTIALS_ERROR from None

    user = db.scalar(select(User).where(User.id == user_id))
    if user is None:
        raise CREDENTIALS_ERROR
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled"
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_session_user(request: Request, user: CurrentUser) -> User:
    """Like ``CurrentUser``, but refuses personal access tokens.

    For managing tokens, the password, the account and broker keys: a token
    handed to a tool must not be able to escalate or lock its owner out.
    """
    if getattr(request.state, "via_api_token", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Sign in to WealthOS to do this; access tokens cannot.")
    return user


SessionUser = Annotated[User, Depends(get_session_user)]


def get_feed(user: CurrentUser, db: DbSession) -> Feed:
    """The requesting user's market-data feed (Upstox if connected)."""
    return feed_for(db, user)


CurrentFeed = Annotated[Feed, Depends(get_feed)]
