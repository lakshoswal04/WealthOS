"""The last live option chain captured per underlying and expiry.

Market data only (no user fields), shared by everyone: when nobody has a
live Upstox session, the smart chain shows the newest capture, labelled with
its time, instead of an empty page.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class OptionChainSnapshot(Base):
    __tablename__ = "option_chain_snapshots"
    __table_args__ = (UniqueConstraint("underlying", "expiry", name="uq_option_chain_snapshots_underlying_expiry"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    underlying: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    expiry: Mapped[str] = mapped_column(String(10), nullable=False)          # YYYY-MM-DD
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
