"""Personal access tokens, for tools that act for a user (the WealthOS MCP server).

A token is ``wos_`` plus 32 random bytes, shown once. Only its SHA-256 hash is
stored, so a database leak does not leak working tokens. Tokens can read and
paper-trade like the user, but cannot manage tokens, change the password,
delete the account or touch broker keys: those routes require a real sign-in.
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ApiToken, User

PREFIX = "wos_"
MAX_TOKENS = 10


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def is_token(credential: str) -> bool:
    return credential.startswith(PREFIX)


def create(db: Session, user: User, name: str) -> dict:
    active = db.scalars(select(ApiToken).where(ApiToken.user_id == user.id, ApiToken.revoked_at.is_(None))).all()
    if len(active) >= MAX_TOKENS:
        raise ValueError(f"You can have up to {MAX_TOKENS} active tokens; revoke one first.")
    token = PREFIX + secrets.token_urlsafe(32)
    row = ApiToken(user_id=user.id, name=name.strip()[:60] or "Token", prefix=token[:10], token_hash=_hash(token))
    db.add(row)
    db.commit()
    db.refresh(row)
    return {**token_dict(row), "token": token}


def token_dict(row: ApiToken) -> dict:
    return {"id": row.id, "name": row.name, "prefix": row.prefix,
            "created_at": row.created_at.isoformat() if row.created_at else None,
            "last_used_at": row.last_used_at.isoformat() if row.last_used_at else None,
            "uses": row.uses, "revoked": row.revoked_at is not None}


def list_tokens(db: Session, user: User) -> list[dict]:
    rows = db.scalars(select(ApiToken).where(ApiToken.user_id == user.id, ApiToken.revoked_at.is_(None))
                      .order_by(ApiToken.id.desc())).all()
    return [token_dict(r) for r in rows]


def revoke(db: Session, user: User, token_id: int) -> bool:
    row = db.get(ApiToken, token_id)
    if row is None or row.user_id != user.id or row.revoked_at is not None:
        return False
    row.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return True


def user_for(db: Session, token: str) -> User | None:
    """The user a token belongs to, or None if it is unknown or revoked."""
    row = db.scalar(select(ApiToken).where(ApiToken.token_hash == _hash(token), ApiToken.revoked_at.is_(None)))
    if row is None:
        return None
    row.last_used_at = datetime.now(timezone.utc)
    row.uses = (row.uses or 0) + 1
    db.commit()
    return db.get(User, row.user_id)
