"""Comparable rolling performance measures for public jurisdictions."""
from collections import Counter, defaultdict

from app.services.analytics.activity import resolved_date, utc_date, verified

MIN_REPORTS = 20
MIN_COVERAGE = 80
WEIGHTS = {"verified_resolution_rate": .50, "sla_compliance_rate": .30, "backlog_health_score": .20}

CASE_FIELDS = {
    "complaint_id": 1, "location.city_id": 1, "department": 1, "created_at": 1, "incident_id": 1,
    "status": 1, "sla_due_at": 1, "fully_verified": 1, "resolution_approvals": 1, "resolved_at": 1,
    "status_history.status": 1, "status_history.at": 1, "data_label": 1,
}


def percentage(numerator, denominator):
    return 100 * numerator / denominator if denominator else None


def case_city(item):
    return (item.get("location") or {}).get("city_id")


def valid_case(item):
    return bool(item.get("complaint_id") and item.get("data_label") != "Demo" and item.get("status")
                and item["status"] != "Rejected" and utc_date(item.get("created_at")))


def case_key(item):
    return case_city(item), bool(item.get("incident_id")), item.get("incident_id") or item["complaint_id"]


async def canonical_cases(repo, cities, start, end):
    query = {"location.city_id": {"$in": cities}, "created_at": {"$lt": end},
             "status": {"$ne": "Rejected"}, "data_label": {"$ne": "Demo"}}
    if repo.use_memory:
        rows = [row async for row in repo.stream("complaints", query) if valid_case(row)]
        rows.sort(key=lambda item: (utc_date(item["created_at"]), item["complaint_id"]))
        seen = set()
        canonical = []
        for row in rows:
            key = case_key(row)
            if key not in seen:
                seen.add(key)
                if utc_date(row["created_at"]) >= start:
                    canonical.append(row)
        return canonical

    # Scan indexed date ranges, deduplicate the cohort, then probe the incident index
    # for older primary reports. A duplicate filed in a new window never adds a case.
    pipeline = [
        {"$match": {**query, "created_at": {"$gte": start, "$lt": end},
                    "complaint_id": {"$type": "string"},
                    "status": {"$type": "string", "$nin": ["", "Rejected"]}}},
        {"$project": CASE_FIELDS},
        {"$sort": {"created_at": 1, "complaint_id": 1}},
        {"$group": {"_id": {"city": "$location.city_id", "case": {
            "$cond": [{"$in": [{"$ifNull": ["$incident_id", ""]}, [""]]},
                      {"complaint": "$complaint_id"}, {"incident": "$incident_id"}]}},
            "first": {"$first": "$$ROOT"}}},
        {"$lookup": {"from": "complaints", "localField": "first.incident_id", "foreignField": "incident_id",
                     "let": {"city": "$_id.city", "incident": "$_id.case.incident"},
                     "pipeline": [
                         {"$match": {"created_at": {"$lt": start, "$type": "date"},
                                     "data_label": {"$ne": "Demo"}, "complaint_id": {"$type": "string"},
                                     "status": {"$type": "string", "$nin": ["", "Rejected"]},
                                     "$expr": {"$and": [
                                         {"$eq": ["$location.city_id", "$$city"]},
                                         {"$ne": [{"$ifNull": ["$$incident", ""]}, ""]},
                                     ]}}},
                         {"$limit": 1}, {"$project": {"_id": 1}},
                     ], "as": "earlier"}},
        {"$match": {"earlier.0": {"$exists": False}}},
        {"$replaceWith": "$first"},
    ]
    return [row async for row in repo.db.complaints.aggregate(pipeline, allowDiskUse=True)]


def rank_cases(rows, cities, now, scope):
    city_names = {city["city_id"]: city["name"] for city in cities}
    groups = defaultdict(Counter)
    if scope == "national":
        for city_id in city_names:
            groups[city_id]
    seen = set()
    for row in sorted(filter(valid_case, rows), key=lambda item: (utc_date(item["created_at"]), item["complaint_id"])):
        city_id = case_city(row)
        if city_id not in city_names or case_key(row) in seen:
            continue
        seen.add(case_key(row))
        group = city_id if scope == "national" else row.get("department")
        if not group:
            continue
        counts = groups[group]
        opened = utc_date(row["created_at"])
        due = utc_date(row.get("sla_due_at"))
        if due and due < opened:
            due = None
        closed = resolved_date(row)
        done = verified(row)
        active = row["status"] != "Resolved"
        if active:
            counts["active"] += 1
            counts["active_with_sla"] += bool(due)
            counts["overdue"] += bool(due and due < now)
        if active and due and due >= now:
            continue
        counts["eligible"] += 1
        counts["verified"] += done
        counts["with_sla"] += bool(due)
        counts["on_time"] += bool(done and due and closed and opened <= closed <= min(due, now))

    rankings, insufficient = [], []
    for key, counts in groups.items():
        eligible, with_sla, active = (counts[field] for field in ("eligible", "with_sla", "active"))
        coverage = percentage(with_sla, eligible)
        backlog_coverage = percentage(counts["active_with_sla"], active)
        entry = {"id": key, "name": city_names[key] if scope == "national" else key, "eligible_reports": eligible,
                 "sla_sample": with_sla, "active_cases": active, "active_sla_sample": counts["active_with_sla"],
                 "sla_coverage_rate": round(coverage, 2) if coverage is not None else None,
                 "backlog_sla_coverage_rate": round(backlog_coverage, 2) if backlog_coverage is not None else None}
        if eligible < MIN_REPORTS or (coverage or 0) < MIN_COVERAGE or (active and (backlog_coverage or 0) < MIN_COVERAGE):
            insufficient.append(entry)
            continue
        components = {
            "verified_resolution_rate": percentage(counts["verified"], eligible),
            "sla_compliance_rate": percentage(counts["on_time"], eligible),
            "backlog_health_score": 100 - (percentage(counts["overdue"], counts["active_with_sla"]) if active else 0),
        }
        rankings.append({**entry, **{key: round(value, 2) for key, value in components.items()},
                         "score": round(sum(components[key] * weight for key, weight in WEIGHTS.items()), 2)})

    rankings.sort(key=lambda row: (-row["score"], -row["verified_resolution_rate"], -row["eligible_reports"], row["id"]))
    insufficient.sort(key=lambda row: row["id"])
    return {"rankings": [{"rank": index + 1, **row} for index, row in enumerate(rankings[:10])],
            "insufficient_data": insufficient, "qualified_count": len(rankings)}
