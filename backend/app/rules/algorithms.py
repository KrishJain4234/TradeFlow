from datetime import datetime, timezone
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.audit.service import record_audit_event
from app.core.models import Algorithm, MarketSymbol, Notification, Order
from app.market.service import get_stock_quote
from app.orders.schemas import OrderApproveRequest, OrderPreviewRequest
from app.orders.service import approve_order_by_client, create_order_preview
from app.rules.algorithm_schemas import AlgorithmCreateRequest
from app.rules.strategy_runtime import evaluate_strategy, validate_strategy


def create_algorithm(db: Session, user_id: str, payload: AlgorithmCreateRequest) -> Algorithm:
    symbol = payload.symbol.upper().strip()
    if payload.strategy_code:
        try:
            spec = validate_strategy(payload.strategy_code)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        expected = (symbol, payload.side, payload.quantity, payload.trigger_condition, payload.trigger_price, payload.stop_loss_price, payload.take_profit_price)
        received = (spec["symbol"], spec["side"], spec["quantity"], spec["trigger_condition"], spec["trigger_price"], spec["stop_loss_price"], spec["take_profit_price"])
        if received != expected:
            raise HTTPException(status_code=422, detail="Python strategy actions must match the reviewed form values")
    if not db.query(MarketSymbol).filter(MarketSymbol.symbol == symbol).first():
        raise HTTPException(status_code=404, detail=f"Symbol '{symbol}' not found")
    algorithm = Algorithm(
        user_id=user_id,
        symbol=symbol,
        side=payload.side,
        quantity=payload.quantity,
        trigger_condition=payload.trigger_condition,
        trigger_price=payload.trigger_price,
        stop_loss_price=payload.stop_loss_price,
        take_profit_price=payload.take_profit_price,
        strategy_code=payload.strategy_code,
        status="ACTIVE",
    )
    db.add(algorithm)
    db.flush()
    record_audit_event(db, user_id, "ALGORITHM_CREATED", algorithm.id, {
        "symbol": symbol,
        "side": payload.side,
        "quantity": payload.quantity,
        "trigger_condition": payload.trigger_condition,
        "trigger_price": str(payload.trigger_price),
        "stop_loss_price": str(payload.stop_loss_price) if payload.stop_loss_price is not None else None,
        "take_profit_price": str(payload.take_profit_price) if payload.take_profit_price is not None else None,
    })
    db.commit()
    db.refresh(algorithm)
    return algorithm


def list_algorithms(db: Session, user_id: str) -> list[Algorithm]:
    return db.query(Algorithm).filter(Algorithm.user_id == user_id).order_by(Algorithm.created_at.desc()).all()


def pause_algorithm(db: Session, user_id: str, algorithm_id: str) -> Algorithm:
    algorithm = db.query(Algorithm).filter(Algorithm.id == algorithm_id, Algorithm.user_id == user_id).first()
    if not algorithm:
        raise HTTPException(status_code=404, detail="Algorithm not found")
    if algorithm.status not in {"ACTIVE", "PAUSED"}:
        raise HTTPException(status_code=409, detail="This algorithm cannot be paused or resumed in its current state")
    algorithm.status = "PAUSED" if algorithm.status == "ACTIVE" else "ACTIVE"
    record_audit_event(db, user_id, "ALGORITHM_STATUS_CHANGED", algorithm.id, {"status": algorithm.status})
    db.commit()
    db.refresh(algorithm)
    return algorithm


def delete_algorithm(db: Session, user_id: str, algorithm_id: str) -> None:
    algorithm = db.query(Algorithm).filter(Algorithm.id == algorithm_id, Algorithm.user_id == user_id).first()
    if not algorithm:
        raise HTTPException(status_code=404, detail="Algorithm not found")
    if algorithm.status in {"ENTRY_PENDING", "MONITORING", "EXIT_PENDING"}:
        raise HTTPException(status_code=409, detail="Resolve or cancel its pending order before deleting this algorithm")
    record_audit_event(db, user_id, "ALGORITHM_DELETED", algorithm.id)
    db.delete(algorithm)
    db.commit()


def _notify(db: Session, algorithm: Algorithm, message: str) -> None:
    db.add(Notification(user_id=algorithm.user_id, type="ALGORITHM_UPDATE", message=message))


def evaluate_algorithms(db: Session) -> dict[str, int]:
    """Execute supported conditional strategies through the simulated order service."""
    created_orders = 0
    now = datetime.now(timezone.utc)
    algorithms = db.query(Algorithm).filter(
        Algorithm.status.in_(["ACTIVE", "ENTRY_PENDING", "MONITORING", "EXIT_PENDING"])
    ).all()

    for algorithm in algorithms:
        quote = get_stock_quote(db, algorithm.symbol)
        if not quote or quote.price.status != "ok" or quote.price.value is None or quote.price.source == "demo":
            # Never turn the seeded fallback price into an automatic simulated fill.
            continue
        current_price = quote.price.value

        if algorithm.status == "ACTIVE":
            triggered = (
                bool(evaluate_strategy(algorithm.strategy_code, algorithm.symbol, current_price))
                if algorithm.strategy_code else (
                    (algorithm.trigger_condition == "PRICE_ABOVE" and current_price >= algorithm.trigger_price)
                    or (algorithm.trigger_condition == "PRICE_BELOW" and current_price <= algorithm.trigger_price)
                )
            )
            if not triggered:
                continue
            order = None
            try:
                order = create_order_preview(db, algorithm.user_id, OrderPreviewRequest(
                    symbol=algorithm.symbol, side=algorithm.side, quantity=algorithm.quantity, order_type="MARKET"
                ))
                algorithm.entry_order_id = order.order_id
                algorithm.triggered_at = now
                approve_order_by_client(
                    db, algorithm.user_id, order.order_id,
                    OrderApproveRequest(version=order.version, payload_hash=order.payload_hash, method="ALGORITHM"),
                    f"ALGORITHM:{algorithm.id}:ENTRY",
                )
                algorithm.status = "MONITORING" if algorithm.stop_loss_price is not None or algorithm.take_profit_price is not None else "COMPLETED"
                _notify(db, algorithm, f"Algorithm filled: {algorithm.side} {algorithm.quantity} {algorithm.symbol}. Your simulated portfolio has been updated.")
                if algorithm.status == "MONITORING":
                    _notify(db, algorithm, f"Stop loss and take profit monitoring started for {algorithm.symbol}.")
                record_audit_event(db, algorithm.user_id, "ALGORITHM_TRIGGERED", algorithm.id, {"order_id": order.order_id, "price": str(current_price)})
                created_orders += 1
            except HTTPException as exc:
                if order is not None:
                    algorithm.entry_order_id = order.order_id
                    algorithm.status = "ENTRY_PENDING"
                    _notify(db, algorithm, f"Algorithm order needs your review: {exc.detail}")
                else:
                    algorithm.status = "FAILED"
                    _notify(db, algorithm, f"Algorithm could not create its order: {exc.detail}")
                    record_audit_event(db, algorithm.user_id, "ALGORITHM_ORDER_FAILED", algorithm.id, {"detail": str(exc.detail)})
            continue

        if algorithm.status in {"ENTRY_PENDING", "EXIT_PENDING"}:
            linked_id = algorithm.entry_order_id if algorithm.status == "ENTRY_PENDING" else algorithm.exit_order_id
            linked_order = db.query(Order).filter(Order.id == linked_id, Order.user_id == algorithm.user_id).first() if linked_id else None
            if not linked_order:
                algorithm.status = "FAILED"
                continue
            if linked_order.status == "FILLED":
                if algorithm.status == "ENTRY_PENDING":
                    if algorithm.stop_loss_price is not None or algorithm.take_profit_price is not None:
                        algorithm.status = "MONITORING"
                        _notify(db, algorithm, f"{algorithm.symbol} entry filled. Stop loss and take profit monitoring has started.")
                    else:
                        algorithm.status = "COMPLETED"
                else:
                    algorithm.status = "COMPLETED"
                    _notify(db, algorithm, f"{algorithm.symbol} protective exit filled; the algorithm is complete.")
            elif linked_order.status in {"REJECTED", "EXPIRED"}:
                if algorithm.status == "EXIT_PENDING":
                    algorithm.status = "FAILED"
                    _notify(db, algorithm, f"Protective exit for {algorithm.symbol} was {linked_order.status.lower()}. The position may now be unprotected; review it in your portfolio.")
                else:
                    algorithm.status = "FAILED"
                    _notify(db, algorithm, f"Entry order for {algorithm.symbol} was {linked_order.status.lower()}; algorithm stopped.")
            continue

        if algorithm.status == "MONITORING":
            is_long = algorithm.side == "BUY"
            stop_hit = algorithm.stop_loss_price is not None and (current_price <= algorithm.stop_loss_price if is_long else current_price >= algorithm.stop_loss_price)
            target_hit = algorithm.take_profit_price is not None and (current_price >= algorithm.take_profit_price if is_long else current_price <= algorithm.take_profit_price)
            if not (stop_hit or target_hit):
                continue
            order = None
            try:
                order = create_order_preview(db, algorithm.user_id, OrderPreviewRequest(
                    symbol=algorithm.symbol, side="SELL" if is_long else "BUY", quantity=algorithm.quantity, order_type="MARKET"
                ))
                algorithm.exit_order_id = order.order_id
                reason = "stop loss" if stop_hit else "take profit"
                approve_order_by_client(
                    db, algorithm.user_id, order.order_id,
                    OrderApproveRequest(version=order.version, payload_hash=order.payload_hash, method="ALGORITHM"),
                    f"ALGORITHM:{algorithm.id}:EXIT",
                )
                algorithm.status = "COMPLETED"
                _notify(db, algorithm, f"{reason.title()} reached and protective exit filled for {algorithm.symbol}. Your simulated portfolio has been updated.")
                record_audit_event(db, algorithm.user_id, "ALGORITHM_EXIT_TRIGGERED", algorithm.id, {"order_id": order.order_id, "reason": reason, "price": str(current_price)})
                created_orders += 1
            except HTTPException as exc:
                if order is not None:
                    algorithm.exit_order_id = order.order_id
                    algorithm.status = "EXIT_PENDING"
                    _notify(db, algorithm, f"Protective exit for {algorithm.symbol} needs your review: {exc.detail}")
                else:
                    algorithm.status = "FAILED"
                    _notify(db, algorithm, f"Protective exit order for {algorithm.symbol} could not be created: {exc.detail}")
                    record_audit_event(db, algorithm.user_id, "ALGORITHM_EXIT_FAILED", algorithm.id, {"detail": str(exc.detail)})

    db.commit()
    return {"orders_created": created_orders}
