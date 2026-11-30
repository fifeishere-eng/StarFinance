"""Business-timezone date helpers and reporting-period resolution."""
import calendar
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from app.errors import bad_request
from app.models import Business

PeriodKey = Literal["today", "this_week", "this_month", "last_month", "custom"]


def business_now(business: Business) -> datetime:
    return datetime.now(ZoneInfo(business.timezone))


def business_today(business: Business) -> date:
    return business_now(business).date()


def week_start(d: date) -> date:
    """Business week runs Monday to Sunday."""
    return d - timedelta(days=d.weekday())


def month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    idx = year * 12 + (month - 1) + delta
    return idx // 12, idx % 12 + 1


def _add_months_clamped(d: date, delta: int) -> date:
    y, m = shift_month(d.year, d.month, delta)
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


@dataclass(frozen=True)
class Period:
    key: str
    start: date
    end: date
    previous_start: date
    previous_end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1


def resolve_period(
    key: PeriodKey | str,
    today: date,
    start: date | None = None,
    end: date | None = None,
) -> Period:
    """Resolve a named reporting period and its equivalent previous period."""
    if key == "today":
        s = e = today
        ps = pe = today - timedelta(days=1)
    elif key == "this_week":
        s, e = week_start(today), today
        ps = s - timedelta(days=7)
        pe = e - timedelta(days=7)
    elif key == "this_month":
        s, e = today.replace(day=1), today
        ps = _add_months_clamped(s, -1)
        pe = _add_months_clamped(e, -1)
    elif key == "last_month":
        y, m = shift_month(today.year, today.month, -1)
        s, e = month_bounds(y, m)
        py, pm = shift_month(y, m, -1)
        ps, pe = month_bounds(py, pm)
    elif key == "custom":
        if start is None or end is None:
            raise bad_request("invalid_period", "A custom range needs both a start and an end date.")
        if end < start:
            raise bad_request("invalid_period", "The end date cannot be before the start date.")
        s, e = start, end
        length = (e - s).days + 1
        pe = s - timedelta(days=1)
        ps = pe - timedelta(days=length - 1)
    else:
        raise bad_request("invalid_period", f"Unknown period '{key}'.")
    return Period(key=key, start=s, end=e, previous_start=ps, previous_end=pe)
