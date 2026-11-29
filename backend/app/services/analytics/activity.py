from collections import Counter, defaultdict
from datetime import datetime, timezone


VERIFIED_QUERY = {
    "status": "Resolved", "fully_verified": True,
    "resolution_approvals.contractor": True, "resolution_approvals.government": True,
    "data_label": {"$ne": "Demo"},
}


def verified(report):
    return bool(report and report.get("status") == "Resolved" and report.get("fully_verified") is True
                and all((report.get("resolution_approvals") or {}).get(role) is True for role in ("contractor", "government"))
                and report.get("data_label") != "Demo")


def utc_date(value):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
    return None


def resolved_date(report):
    if report.get("status") != "Resolved":
        return None
    explicit = utc_date(report.get("resolved_at"))
    if explicit:
        return explicit
    return max((date for event in report.get("status_history", []) if event.get("status") == "Resolved"
                if (date := utc_date(event.get("at")))), default=None)


async def impact_stats(rows, start, end):
    totals = Counter()
    categories = Counter()
    departments = defaultdict(Counter)
    trend = defaultdict(Counter)
    total_hours = 0
    sample_size = 0

    def in_window(date):
        return date and (start is None or start <= date) and (end is None or date < end)

    async for item in rows:
        created, closed = utc_date(item.get("created_at")), resolved_date(item)
        if in_window(closed):
            trend[closed.strftime("%Y-%m")]["resolutions"] += 1
        if not in_window(created):
            continue
        trend[created.strftime("%Y-%m")]["reports"] += 1
        is_resolved = item.get("status") == "Resolved"
        is_active = item.get("status") not in {"Resolved", "Rejected"}
        department = departments[item.get("department") or "Unassigned"]
        categories[item.get("category") or "Other"] += 1
        totals["total"] += 1
        totals["active"] += is_active
        totals["resolved"] += is_resolved
        totals["verified"] += verified(item)
        department["reports"] += 1
        department["active"] += is_active
        department["resolved"] += is_resolved
        if closed and created <= closed:
            total_hours += (closed - created).total_seconds() / 3600
            sample_size += 1

    return {
        "total_reports": totals["total"], "active_reports": totals["active"],
        "resolved_reports": totals["resolved"], "verified_resolutions": totals["verified"],
        "resolution_rate": round(100 * totals["resolved"] / totals["total"], 2) if totals["total"] else 0,
        "average_resolution_hours": round(total_hours / sample_size, 2) if sample_size else None,
        "resolution_time_sample_count": sample_size,
        "category_distribution": dict(categories),
        "departments": [{"department": name, **counts} for name, counts in sorted(departments.items())],
        "trends": [{"month": month, "reports": counts["reports"], "resolutions": counts["resolutions"]}
                   for month, counts in sorted(trend.items())],
    }
