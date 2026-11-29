from datetime import datetime, timedelta, timezone

from app.services.analytics.leaderboard import rank_cases

NOW = datetime(2026, 11, 29, tzinfo=timezone.utc)
CITY = {'city_id': 'a', 'name': 'A', 'country': 'Pakistan'}


def case(i, **fields):
    return {'complaint_id': f'CP-{i:03}', 'created_at': NOW - timedelta(days=10),
            'location': {'city_id': 'a'}, 'department': 'Roads', 'status': 'In Progress',
            'sla_due_at': NOW - timedelta(days=1), **fields}


def test_score_counts_only_verified_completion_and_actual_deadlines():
    approvals = {'contractor': True, 'government': True}
    rows = [case(i, status='Resolved', fully_verified=True, resolution_approvals=approvals,
                 resolved_at=NOW - timedelta(days=2)) for i in range(12)]
    rows += [case(12, status='Resolved', fully_verified=True, resolution_approvals=approvals, resolved_at=NOW)]
    rows += [case(13, status='Resolved', fully_verified=False, resolved_at=NOW - timedelta(days=2))]
    rows += [case(i) for i in range(14, 20)]
    rows += [case(20, sla_due_at=NOW + timedelta(days=1))]
    result = rank_cases(rows, [CITY], NOW, 'city')['rankings'][0]
    assert result['eligible_reports'] == 20
    assert result['verified_resolution_rate'] == 65
    assert result['sla_compliance_rate'] == 60
    assert result['backlog_health_score'] == 14.29
    assert result['score'] == 53.36


def test_missing_sla_and_duplicates_cannot_qualify():
    rows = [case(i, sla_due_at=None, incident_id=f'INC-{i}') for i in range(4)]
    rows += [case(i, incident_id=f'INC-{i}') for i in range(4, 19)]
    rows += [case(22, incident_id='INC-0'), case(23, status='Rejected'), case(24, data_label='Demo')]
    result = rank_cases(rows, [CITY], NOW, 'national')
    assert result['rankings'] == []
    assert result['insufficient_data'][0]['eligible_reports'] == 19
    assert result['insufficient_data'][0]['sla_coverage_rate'] == 78.95


def test_zero_backlog_and_ties_are_deterministic_between_scopes():
    done = dict(status='Resolved', fully_verified=True, resolution_approvals={'contractor': True, 'government': True},
                resolved_at=NOW - timedelta(days=2))
    other = {'city_id': 'b', 'name': 'B', 'country': 'Pakistan'}
    rows = [case(i, **done) for i in range(20)] + [case(i, location={'city_id': 'b'}, **done) for i in range(20, 40)]
    national = rank_cases(list(reversed(rows)), [other, CITY], NOW, 'national')['rankings']
    city = rank_cases(rows, [CITY], NOW, 'city')['rankings'][0]
    assert [row['id'] for row in national] == ['a', 'b']
    assert all(row['score'] == city['score'] == row['backlog_health_score'] == 100 for row in national)


def test_twenty_cases_without_enough_deadline_coverage_do_not_rank():
    rows = [case(i, status='Resolved', sla_due_at=None) for i in range(5)]
    rows += [case(i, status='Resolved') for i in range(5, 20)]
    result = rank_cases(rows, [CITY], NOW, 'national')
    assert result['rankings'] == []
    assert result['insufficient_data'][0]['eligible_reports'] == 20
    assert result['insufficient_data'][0]['sla_coverage_rate'] == 75
