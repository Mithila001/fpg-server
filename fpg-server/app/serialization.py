from collections.abc import Mapping
from dataclasses import fields, is_dataclass
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
import math
from pathlib import Path
from uuid import UUID

from pydantic import BaseModel


def to_json_value(value):
    if isinstance(value, Enum):
        return to_json_value(value.value)
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float) and math.isfinite(value):
        return value
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, (Path, UUID, Decimal)):
        return str(value)
    if isinstance(value, BaseModel):
        return to_json_value(value.model_dump(mode="json"))
    if is_dataclass(value) and not isinstance(value, type):
        return {field.name: to_json_value(getattr(value, field.name)) for field in fields(value)}
    if isinstance(value, Mapping):
        return {str(to_json_value(key)): to_json_value(item) for key, item in value.items()}
    if isinstance(value, (set, frozenset)):
        return [to_json_value(item) for item in sorted(value, key=str)]
    if isinstance(value, (list, tuple)):
        return [to_json_value(item) for item in value]
    if hasattr(value, "__geo_interface__"):
        return to_json_value(value.__geo_interface__)
    if hasattr(value, "tolist"):
        return to_json_value(value.tolist())
    raise TypeError(f"Unsupported or non-finite value: {type(value).__name__}")
