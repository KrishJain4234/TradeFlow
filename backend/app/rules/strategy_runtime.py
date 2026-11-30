import ast
from decimal import Decimal, InvalidOperation
from typing import Any


class StrategySyntaxError(ValueError):
    pass


def _number(node: ast.AST) -> Decimal:
    if not isinstance(node, ast.Constant) or isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
        raise StrategySyntaxError("Strategy values must be numeric literals")
    try:
        value = Decimal(str(node.value))
    except InvalidOperation as exc:
        raise StrategySyntaxError("Invalid numeric value") from exc
    if not value.is_finite() or value <= 0:
        raise StrategySyntaxError("Prices must be greater than zero")
    return value


def _condition_spec(node: ast.AST) -> tuple[str, str, Decimal, bool]:
    if not isinstance(node, ast.Compare) or len(node.ops) != 1 or len(node.comparators) != 1:
        raise StrategySyntaxError("Use one comparison such as price('TCS') >= 3000")
    call = node.left
    if not isinstance(call, ast.Call) or not isinstance(call.func, ast.Name) or call.func.id != "price" or len(call.args) != 1 or call.keywords:
        raise StrategySyntaxError("The condition must compare price('SYMBOL') with a number")
    if not isinstance(call.args[0], ast.Constant) or not isinstance(call.args[0].value, str):
        raise StrategySyntaxError("price() requires a quoted stock symbol")
    symbol = call.args[0].value.strip().upper()
    if not symbol or len(symbol) > 20 or not symbol.replace('.', '').replace('-', '').isalnum():
        raise StrategySyntaxError("Invalid stock symbol in price()")
    op = node.ops[0]
    if isinstance(op, (ast.Gt, ast.GtE)):
        condition = "PRICE_ABOVE"
    elif isinstance(op, (ast.Lt, ast.LtE)):
        condition = "PRICE_BELOW"
    else:
        raise StrategySyntaxError("Use >, >=, <, or <= for the trigger condition")
    return symbol, condition, _number(node.comparators[0]), isinstance(op, (ast.GtE, ast.LtE))


def validate_strategy(source: str) -> dict[str, Any]:
    if not source or len(source) > 4000:
        raise StrategySyntaxError("Python strategy must be between 1 and 4000 characters")
    try:
        tree = ast.parse(source, mode="exec")
    except SyntaxError as exc:
        raise StrategySyntaxError(f"Python syntax error on line {exc.lineno}") from exc
    if len(list(ast.walk(tree))) > 100:
        raise StrategySyntaxError("Strategy is too complex")
    if len(tree.body) != 1 or not isinstance(tree.body[0], ast.If):
        raise StrategySyntaxError("Use one if condition followed by one place_order() call")
    statement = tree.body[0]
    if statement.orelse or len(statement.body) != 1 or not isinstance(statement.body[0], ast.Expr):
        raise StrategySyntaxError("The if block must contain only one place_order() call and no else block")
    symbol, condition, trigger_price, inclusive = _condition_spec(statement.test)
    call = statement.body[0].value
    if not isinstance(call, ast.Call) or not isinstance(call.func, ast.Name) or call.func.id != "place_order":
        raise StrategySyntaxError("The if block must call place_order()")
    if len(call.args) != 1 or call.keywords and any(keyword.arg is None for keyword in call.keywords):
        raise StrategySyntaxError("Use place_order('BUY' or 'SELL', quantity=...)")
    if not isinstance(call.args[0], ast.Constant) or call.args[0].value not in {"BUY", "SELL"}:
        raise StrategySyntaxError("Order side must be BUY or SELL")
    values: dict[str, Any] = {"side": call.args[0].value}
    for keyword in call.keywords:
        if keyword.arg not in {"quantity", "stop_loss", "take_profit"}:
            raise StrategySyntaxError(f"Unsupported place_order argument: {keyword.arg}")
        if keyword.arg in values:
            raise StrategySyntaxError(f"{keyword.arg} may only be set once")
        if keyword.arg == "quantity":
            if not isinstance(keyword.value, ast.Constant) or isinstance(keyword.value.value, bool) or not isinstance(keyword.value.value, int):
                raise StrategySyntaxError("quantity must be an integer literal")
            values["quantity"] = keyword.value.value
        else:
            values[keyword.arg] = _number(keyword.value)
    if "quantity" not in values or not 1 <= values["quantity"] <= 100000:
        raise StrategySyntaxError("Set quantity to an integer from 1 to 100000")
    if values["side"] == "BUY":
        if values.get("stop_loss") is not None and values["stop_loss"] >= trigger_price:
            raise StrategySyntaxError("BUY stop_loss must be below the entry trigger")
        if values.get("take_profit") is not None and values["take_profit"] <= trigger_price:
            raise StrategySyntaxError("BUY take_profit must be above the entry trigger")
    else:
        if values.get("stop_loss") is not None and values["stop_loss"] <= trigger_price:
            raise StrategySyntaxError("SELL stop_loss must be above the entry trigger")
        if values.get("take_profit") is not None and values["take_profit"] >= trigger_price:
            raise StrategySyntaxError("SELL take_profit must be below the entry trigger")
    return {
        "symbol": symbol,
        "trigger_condition": condition,
        "trigger_price": trigger_price,
        "inclusive": inclusive,
        "side": values["side"],
        "quantity": values["quantity"],
        "stop_loss_price": values.get("stop_loss"),
        "take_profit_price": values.get("take_profit"),
    }


def evaluate_strategy(source: str, symbol: str, current_price: Decimal) -> dict[str, Any] | None:
    """Interpret a validated one-condition strategy without Python eval/exec or ambient access."""
    spec = validate_strategy(source)
    if spec["symbol"] != symbol.upper():
        return None
    threshold = spec["trigger_price"]
    if spec["trigger_condition"] == "PRICE_ABOVE":
        matched = current_price >= threshold if spec["inclusive"] else current_price > threshold
    else:
        matched = current_price <= threshold if spec["inclusive"] else current_price < threshold
    return spec if matched else None
