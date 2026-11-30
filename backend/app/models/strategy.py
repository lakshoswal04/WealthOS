"""Strategies users write themselves, their paper deployments, and API tokens.

A ``UserStrategy`` is the rule set (``strategy_engine.StrategySpec``) plus the
description it came from and its latest backtest summary. Deploying one
creates a ``StrategyDeployment``: its own paper sub-account, like Autopilot's
sleeve, with a cash balance and a ledger of the shares it bought. Paper
positions merge by symbol, so a deployment only ever sells shares its ledger
says it owns.
"""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class UserStrategy(Base, TimestampMixin):
    __tablename__ = "user_strategies"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)          # what the user typed
    spec: Mapped[dict] = mapped_column(JSONB, nullable=False)       # validated StrategySpec
    last_backtest: Mapped[dict | None] = mapped_column(JSONB)       # summary metrics, no curve


class StrategyDeployment(Base, TimestampMixin):
    __tablename__ = "strategy_deployments"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    strategy_id: Mapped[int] = mapped_column(ForeignKey("user_strategies.id", ondelete="CASCADE"), index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="running", nullable=False)   # running | paused | stopped
    capital: Mapped[float] = mapped_column(Float, nullable=False)
    cash: Mapped[float] = mapped_column(Float, nullable=False)
    # {symbol: {"qty": int, "entry_price": float, "entry_date": "YYYY-MM-DD", "sessions": int}}
    positions: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    spec: Mapped[dict] = mapped_column(JSONB, nullable=False)       # the rules as deployed (edits later do not change it)
    last_run_on: Mapped[date | None] = mapped_column(Date)
    stopped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class StrategyRun(Base):
    __tablename__ = "strategy_runs"
    __table_args__ = (UniqueConstraint("deployment_id", "run_on", name="uq_strategy_runs_deployment_day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    deployment_id: Mapped[int] = mapped_column(ForeignKey("strategy_deployments.id", ondelete="CASCADE"), index=True, nullable=False)
    run_on: Mapped[date] = mapped_column(Date, nullable=False)
    mode: Mapped[str] = mapped_column(String(16), nullable=False)       # auto | manual
    orders: Mapped[list | None] = mapped_column(JSONB)
    notes: Mapped[list | None] = mapped_column(JSONB)
    value: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class ApiToken(Base):
    """A personal access token, for tools such as the WealthOS MCP server.

    Only a SHA-256 hash is stored; the token itself is shown once, at creation.
    """

    __tablename__ = "api_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    prefix: Mapped[str] = mapped_column(String(16), nullable=False)          # first characters, to tell tokens apart
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    uses: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
