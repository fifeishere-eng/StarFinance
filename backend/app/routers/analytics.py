"""Analytics endpoints."""
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from app.deps import CurrentBusiness, CurrentUser, DbSession
from app.errors import bad_request
from app.schemas_analytics import (
    ExpensesByCategoryOut,
    OverviewOut,
    RevenueByCategoryOut,
    RevenueByProductOut,
    SalesTrendOut,
    SummaryOut,
)
from app.services import analytics as svc
from app.services.periods import Period, business_today, resolve_period

router = APIRouter(prefix="/analytics", tags=["analytics"])


def get_period(
    business: CurrentBusiness,
    period: Literal["today", "this_week", "this_month", "last_month", "custom"] = "this_month",
    start: date | None = None,
    end: date | None = None,
) -> Period:
    return resolve_period(period, business_today(business), start, end)


PeriodDep = Annotated[Period, Depends(get_period)]


@router.get("/overview", response_model=OverviewOut)
def overview(user: CurrentUser, db: DbSession, period: PeriodDep):
    return svc.overview(db, user.business_id, period)


@router.get("/sales-trend", response_model=SalesTrendOut)
def sales_trend(user: CurrentUser, db: DbSession, period: PeriodDep,
                granularity: Literal["day", "week"] = "day"):
    return svc.sales_trend(db, user.business_id, period.start, period.end, granularity)


@router.get("/revenue-by-category", response_model=RevenueByCategoryOut)
def revenue_by_category(user: CurrentUser, db: DbSession, period: PeriodDep):
    return svc.revenue_by_category(db, user.business_id, period)


@router.get("/revenue-by-product", response_model=RevenueByProductOut)
def revenue_by_product(
    user: CurrentUser,
    db: DbSession,
    period: PeriodDep,
    category_id: int | None = None,
    sort: Literal["revenue_desc", "revenue_asc", "units_desc", "units_asc"] = "revenue_desc",
):
    return svc.revenue_by_product(db, user.business_id, period, category_id, sort)


@router.get("/expenses-by-category", response_model=ExpensesByCategoryOut)
def expenses_by_category(user: CurrentUser, db: DbSession, period: PeriodDep):
    return svc.expenses_by_category(db, user.business_id, period)


@router.get("/weekly-summary", response_model=SummaryOut)
def weekly_summary(user: CurrentUser, business: CurrentBusiness, db: DbSession,
                   week_of: date | None = Query(default=None, description="Any date inside the week")):
    return svc.weekly_summary(db, user.business_id, week_of or business_today(business))


@router.get("/monthly-summary", response_model=SummaryOut)
def monthly_summary(user: CurrentUser, business: CurrentBusiness, db: DbSession,
                    month: str | None = Query(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")):
    if month:
        year, mon = int(month[:4]), int(month[5:7])
    else:
        today = business_today(business)
        year, mon = today.year, today.month
    if year < 2000 or year > 2100:
        raise bad_request("invalid_period", "Month is out of range.")
    return svc.monthly_summary(db, user.business_id, year, mon)
