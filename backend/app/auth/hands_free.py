from datetime import datetime, timedelta, timezone


_grants: dict[str, datetime] = {}
_GRANT_TTL = timedelta(minutes=5)


def authorize(user_id: str) -> int:
    _grants[user_id] = datetime.now(timezone.utc) + _GRANT_TTL
    return int(_GRANT_TTL.total_seconds())


def is_authorized(user_id: str) -> bool:
    expires_at = _grants.get(user_id)
    if not expires_at:
        return False
    if expires_at <= datetime.now(timezone.utc):
        _grants.pop(user_id, None)
        return False
    return True


def revoke(user_id: str) -> None:
    _grants.pop(user_id, None)
