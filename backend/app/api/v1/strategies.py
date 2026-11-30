"""My strategies: describe, test, save and deploy rules on paper.

``/my-strategies`` (not ``/ideas/strategies``, the built-in template library).
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field, ValidationError

from app.api.deps import CurrentUser, DbSession
from app.services import strategy_engine as engine
from app.services import strategy_parser, strategy_service as svc

router = APIRouter(prefix="/my-strategies", tags=["my strategies"])


class ParseIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class BacktestIn(BaseModel):
    spec: engine.StrategySpec
    years: Literal[1, 2, 5] = 2


class SaveIn(BaseModel):
    spec: engine.StrategySpec
    description: str | None = Field(default=None, max_length=2000)


class DeployIn(BaseModel):
    capital: float = Field(gt=0, le=1e9)
    confirm: bool = Field(description="Must be true: the user has seen the confirmation card.")


def _guard(call):
    try:
        return call()
    except svc.StrategyNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None
    except (engine.StrategyError, strategy_parser.ParseError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@router.post("/parse")
def parse(payload: ParseIn, user: CurrentUser) -> dict:
    """A plain-English description to draft rules (with the rules in plain English)."""
    result = _guard(lambda: strategy_parser.parse(payload.text))
    spec = engine.StrategySpec.model_validate(result["spec"])
    return {**result, "rules": engine.describe(spec)}


@router.post("/validate")
def validate(payload: dict, user: CurrentUser) -> dict:
    """Check edited rules and render them, without testing."""
    try:
        spec = engine.StrategySpec.model_validate(payload)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail="; ".join(e["msg"] for e in exc.errors()[:4])) from None
    return {"spec": spec.model_dump(), "rules": engine.describe(spec)}


@router.post("/backtest")
def backtest(payload: BacktestIn, user: CurrentUser) -> dict:
    return _guard(lambda: engine.backtest(payload.spec, payload.years))


@router.get("")
def list_strategies(user: CurrentUser, db: DbSession) -> dict:
    return {"strategies": svc.list_strategies(db, user)}


@router.post("", status_code=status.HTTP_201_CREATED)
def create(payload: SaveIn, user: CurrentUser, db: DbSession) -> dict:
    return _guard(lambda: svc.create(db, user, payload.spec, payload.description))


# Deployments are declared before /{strategy_id} so the path is not read as an id.
@router.get("/deployments")
def deployments(user: CurrentUser, db: DbSession) -> dict:
    return {"deployments": svc.list_deployments(db, user)}


@router.get("/deployments/{deployment_id}")
def deployment(deployment_id: int, user: CurrentUser, db: DbSession) -> dict:
    return _guard(lambda: svc.get_deployment(db, user, deployment_id))


@router.post("/deployments/{deployment_id}/run")
def run_now(deployment_id: int, user: CurrentUser, db: DbSession) -> dict:
    return _guard(lambda: svc.run_now(db, user, deployment_id))


@router.post("/deployments/{deployment_id}/{action}")
def set_status(deployment_id: int, action: Literal["pause", "resume", "stop"], user: CurrentUser, db: DbSession,
               sell: bool = True) -> dict:
    return _guard(lambda: svc.set_status(db, user, deployment_id, action, sell=sell))


@router.get("/{strategy_id}")
def get(strategy_id: int, user: CurrentUser, db: DbSession) -> dict:
    return _guard(lambda: svc.get(db, user, strategy_id))


@router.put("/{strategy_id}")
def update(strategy_id: int, payload: SaveIn, user: CurrentUser, db: DbSession) -> dict:
    return _guard(lambda: svc.update(db, user, strategy_id, payload.spec, payload.description))


@router.delete("/{strategy_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(strategy_id: int, user: CurrentUser, db: DbSession) -> None:
    _guard(lambda: svc.delete(db, user, strategy_id))


@router.get("/{strategy_id}/deploy-preview")
def deploy_preview(strategy_id: int, user: CurrentUser, db: DbSession,
                   capital: float = Query(100_000, gt=0, le=1e9)) -> dict:
    return _guard(lambda: svc.deploy_preview(db, user, strategy_id, capital))


@router.post("/{strategy_id}/deploy", status_code=status.HTTP_201_CREATED)
def deploy(strategy_id: int, payload: DeployIn, user: CurrentUser, db: DbSession) -> dict:
    if not payload.confirm:
        raise HTTPException(status_code=422, detail="Review the confirmation card and confirm to deploy.")
    return _guard(lambda: svc.deploy(db, user, strategy_id, payload.capital))
