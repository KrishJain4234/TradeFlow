from datetime import datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, Field, model_validator


class AlgorithmCreateRequest(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    side: Literal["BUY", "SELL"]
    quantity: int = Field(gt=0, le=100000)
    trigger_condition: Literal["PRICE_ABOVE", "PRICE_BELOW"]
    trigger_price: Decimal = Field(gt=0)
    stop_loss_price: Decimal | None = Field(default=None, gt=0)
    take_profit_price: Decimal | None = Field(default=None, gt=0)
    strategy_code: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def validate_protection_levels(self):
        if self.side == "BUY":
            if self.stop_loss_price is not None and self.stop_loss_price >= self.trigger_price:
                raise ValueError("BUY stop loss must be below the entry trigger price")
            if self.take_profit_price is not None and self.take_profit_price <= self.trigger_price:
                raise ValueError("BUY take profit must be above the entry trigger price")
        else:
            if self.stop_loss_price is not None and self.stop_loss_price <= self.trigger_price:
                raise ValueError("SELL stop loss must be above the entry trigger price")
            if self.take_profit_price is not None and self.take_profit_price >= self.trigger_price:
                raise ValueError("SELL take profit must be below the entry trigger price")
        return self


class AlgorithmResponse(BaseModel):
    id: str
    symbol: str
    side: str
    quantity: int
    trigger_condition: str
    trigger_price: Decimal
    stop_loss_price: Decimal | None = None
    take_profit_price: Decimal | None = None
    strategy_code: str | None = None
    status: str
    entry_order_id: str | None = None
    exit_order_id: str | None = None
    created_at: datetime
    triggered_at: datetime | None = None

    model_config = {"from_attributes": True}
