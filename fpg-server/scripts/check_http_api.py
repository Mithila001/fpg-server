"""Focused ASGI checks using simulated job outcomes and real Core contracts."""
import asyncio
import json
import time
from types import SimpleNamespace as NS

from fpg_core.domain import Point, Polygon, FloorPlan, FloorPlanRoom, RoomType
from fpg_core.floor_plan_ventilation.contracts import AirflowNode, NodeKind, ConnectionFlowResult, ScenarioStatus
from fpg_core.floor_plan_ventilation.config import WindDirection
from fpg_core.floor_plan_scoring.types import EvaluatorExecutionResult, EvaluationStatus
from fpg_core.floor_plan_scoring.evaluators.natural_ventilation import NaturalVentilationEvaluation, NaturalVentilationScoringConfig, VentilationEvaluationStatus
from app.application.jobs import JobSnapshot, JobState, JobTermination, QueueFullError
from app.configuration import load_configuration
from app.main import app


class FakeManager:
    def __init__(self):
        self.jobs = {}
        self.full = False
    def submit(self, request):
        if self.full:
            raise QueueFullError()
        self.jobs['test'] = JobSnapshot('test', JobState.QUEUED, time.time())
        return 'test'
    def get(self, job_id):
        return self.jobs[job_id]
    def cancel(self, job_id):
        j = self.jobs[job_id]
        if j.state not in (JobState.QUEUED, JobState.RUNNING):
            return False
        self.jobs[job_id] = JobSnapshot(j.id, JobState.CANCELLED, j.submitted_at, termination=JobTermination.CANCELLED)
        return True


def sample_result():
    p = Polygon((Point(0, 0), Point(80, 0), Point(80, 60), Point(0, 60)))
    plan = FloorPlan(p, [FloorPlanRoom('room-1', RoomType.BEDROOM, 'Bedroom', p)])
    traffic = {"rules": [{"rule": NS(rule_id="bed_bath", weight=2), "score": 90,
                          "routes": [{"source_id":"room-1", "destination_id":"bath-1", "distance":20.0,
                                      "points": [[1, 2], [3, 4]], "score":90}]}],
               "heatmap": {"cell_size": 2, "cells": [[0, 1, 2]]}}
    flow = ConnectionFlowResult('door-1', 'room-1', 'outside', 0.5, 1.0, 0.12, True)
    node = AirflowNode('room-1', NodeKind.ROOM, 'room-1', RoomType.BEDROOM, p, 100, 48)
    direction = NS(wind_direction=WindDirection.FRONT, weight=0.125, status=ScenarioStatus.CONVERGED,
                   pressure_solution=NS(connections=(flow,)), physical_metrics=None)
    analysis = NS(status='complete', scenario='normal_use', ventilation_config=NS(ceiling_height_m=2.8, reference_wind_speed_mps=2.0), directional_weights=((WindDirection.FRONT, 0.125),),
                  prepared_network=NS(nodes=(node,), connections=()), directions=(direction,), rooms=(), hallway_sections=())
    vent = NaturalVentilationEvaluation(VentilationEvaluationStatus.COMPLETED, 90, 90, 90, 'room-1', 1, (), analysis,
                                       NaturalVentilationScoringConfig(), ())
    evaluation = lambda key, payload: EvaluatorExecutionResult(key, 'functional', EvaluationStatus.COMPLETED, 90, 1,
                                                               contribution=10, visualization_payload=payload)
    value = NS(final_available_floor_plan=plan, active_specification=NS(floor=NS(width=80, length=60)),
               request=NS(placement=None), warnings=(), architectural_evaluation=NS(details=NS(evaluator_results=(
                   evaluation('architectural_floor_traffic_quality', traffic), evaluation('natural_ventilation', vent),
                   evaluation('private_zone_quality', {"routes": [], "clearance": 3})))) )
    return NS(result=NS(value=value), score=90)


async def call(method, path, body=None):
    payload = json.dumps(body).encode() if body is not None else b''
    sent = []
    delivered = False
    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": payload, "more_body": False}
        await asyncio.sleep(10)
        return {"type":"http.disconnect"}
    async def send(message):
        sent.append(message)
    scope = {"type":"http", "asgi":{"version":"3.0"}, "http_version":"1.1", "method":method,
             "scheme":"http", "path":path, "raw_path":path.encode(), "query_string":b'',
             "headers": [(b'content-type', b'application/json')], "client":('test', 1), "server":('test', 80), "root_path":""}
    await app(scope, receive, send)
    status = next(x['status'] for x in sent if x['type'] == 'http.response.start')
    raw = b''.join(x.get('body', b'') for x in sent if x['type'] == 'http.response.body')
    return status, json.loads(raw) if raw else None


async def main():
    manager = FakeManager()
    app.state.server_configuration = load_configuration()
    app.state.generation_jobs = manager
    status, config = await call('GET', '/configuration')
    assert status == 200 and config['project_units_per_meter'] == 10 and config['maximum_budget_seconds'] == 600
    status, schema = await call('GET', '/openapi.json')
    assert status == 200 and '/generation/jobs/{job_id}/result' in schema['paths']
    assert 'text/event-stream' in schema['paths']['/generation/jobs/{job_id}/events']['get']['responses']['200']['content']
    assert 'StreamEvent' in schema['components']['schemas']
    spatial = {"land_boundary":[{"x":0,"y":0},{"x":192,"y":256},{"x":0,"y":400},{"x":-192,"y":144}],
               "roads":[{"boundary_edge_index":0,"role":"main_entry","road_type":"main_road"}]}
    status, data = await call('POST', '/spatial/prepare', spatial)
    assert status == 200 and data['floor_width'] > 0 and data['placement']
    body = {"floor_limits":{"max_width":160,"max_length":120},"aspect_ratio":"4:3",
            "rooms":[{"room_type":x} for x in ('bedroom','bathroom','living_room','kitchen')]}
    for bad in (0, 601, True):
        status, error = await call('POST', '/generation/jobs', {**body, 'budget_seconds':bad})
        assert status == 422 and error['code'] == 'invalid_request'
    for change in ({'minimum_score': 10}, {'aspect_ratio': 'nonsense'}, {'aspect_ratio': 1.4}, {'rooms': [{'room_type': 'hallway'}]},
                   {'placement': {'origin': {'x': 0, 'y': 0}, 'x_axis': [2, 0], 'y_axis': [0, 1]}}):
        status, error = await call('POST', '/generation/jobs', {**body, **change})
        assert status == 422 and error['code'] == 'invalid_request'
    invalid_spatial = {**spatial, 'roads': [{'boundary_edge_index': 6, 'role': 'main_entry', 'road_type': 'main_road'}]}
    assert (await call('POST', '/spatial/prepare', invalid_spatial))[0] == 422
    status, data = await call('POST', '/generation/jobs', body)
    assert status == 202 and data['id'] == 'test'
    status, error = await call('GET', '/generation/jobs/test/result')
    assert status == 409 and error['code'] == 'result_pending'
    status, data = await call('POST', '/generation/jobs/test/cancel')
    assert status == 200 and data['state'] == 'cancelled'
    assert (await call('POST', '/generation/jobs/test/cancel'))[0] == 409
    assert (await call('GET', '/generation/jobs/missing'))[0] == 404
    for state, reason in ((JobState.UNSUCCESSFUL, JobTermination.BUDGET_EXHAUSTED),
                          (JobState.FAILED, JobTermination.ERROR), (JobState.CANCELLED, JobTermination.CANCELLED)):
        manager.jobs['test'] = JobSnapshot('test', state, 1, 2, 4, reason, error='secret diagnostics')
        status, response = await call('GET', '/generation/jobs/test/result')
        assert status == 409 and response['code'] == 'result_unavailable' and 'secret' not in str(response)
    manager.full = True
    assert (await call('POST', '/generation/jobs', body))[0] == 503
    for reason in (JobTermination.TARGET_REACHED, JobTermination.ACCEPTABLE_FALLBACK):
        manager.jobs['test'] = JobSnapshot('test', JobState.SUCCEEDED, 1, 2, 4, reason, sample_result())
        status, result = await call('GET', '/generation/jobs/test/result')
        assert status == 200 and result['termination'] == reason.value and result['floor_plan']['rooms'][0]['area_square_metres'] == 48
        assert len(result['floor_plan']['walls']) == 4
        evaluations = {v['key']:v for v in result['evaluations']}
        assert evaluations['architectural_floor_traffic_quality']['visualization']['rules'][0]['routes'][0]['points'] == [[1,2],[3,4]]
        assert evaluations['natural_ventilation']['visualization']['status'] == 'completed'
        analysis = evaluations['natural_ventilation']['visualization']['analysis']
        assert analysis['nodes'][0]['volume_m3'] == 100
        assert analysis['directions'][0]['flows'][0]['airflow_m3_s'] == 0.12
    print('HTTP API checks: OK')


if __name__ == '__main__':
    asyncio.run(main())

