"""One real Core pipeline through the HTTP, process and SSE layers (not a benchmark)."""
import asyncio
import multiprocessing

from app.application.contracts import GenerationRunOutcome, ProgressEvent, ProgressKind, TerminationReason
from app.application.jobs import GenerationJobManager, _register_core_serialization
from app.configuration import JobConfiguration, load_configuration
from app.main import app
from app.services.contracts import ServiceStatus
from app.services.floor_plan.service import prepare_and_generate
from scripts.check_http_api import call
from scripts.check_sse import read_stream


def one_run(request, deadline, connection, events, policy):
    _register_core_serialization()
    events.send(ProgressEvent(ProgressKind.RUN_STARTED, 1))
    result = prepare_and_generate(request.generation, deadline=deadline, progress=events.send, run_number=1)
    score = result.value.architectural_evaluation.result.total_score if result.status is ServiceStatus.SUCCEEDED else None
    if score is not None and score >= policy.minimum_score:
        run = GenerationRunOutcome(1, result, score, True)
        connection.send(('checkpoint', run))
        connection.recv()
        reason = TerminationReason.TARGET_REACHED if score >= policy.desired_score else TerminationReason.BUDGET_EXHAUSTED
    else:
        reason = TerminationReason.BUDGET_EXHAUSTED
    events.send(ProgressEvent(ProgressKind.RUN_OUTCOME, 1, outcome=result.status.value))
    events.send(ProgressEvent(ProgressKind.QUALITY, 1, outcome='acceptable' if score is not None and score >= policy.minimum_score else 'invalid_or_below_minimum', score=score))
    events.send(('finished', (reason, None, None)))
    connection.recv()


async def main():
    config = load_configuration()
    manager = GenerationJobManager(settings=JobConfiguration(1, 1, 300), policy=config.generation_policy, worker_target=one_run)
    app.state.server_configuration = config
    app.state.generation_jobs = manager
    try:
        spatial_request = {'land_boundary':[{'x':0,'y':0},{'x':192,'y':256},{'x':0,'y':400},{'x':-192,'y':144}],
            'roads':[{'boundary_edge_index':0,'role':'main_entry','road_type':'main_road'}]}
        status, spatial = await call('POST', '/spatial/prepare', spatial_request)
        assert status == 200, spatial
        request = {'floor_limits': {'max_width':160,'max_length':120}, 'aspect_ratio':'4:3',
            'rooms':[{'room_type':kind, 'id':f'{kind}-1', 'requested_size':'medium'}
                     for kind in ('bedroom','bathroom','living_room','kitchen')],
            'budget_seconds':120, 'placement':spatial['placement']}
        status, response = await call('POST', '/generation/jobs', request)
        assert status == 202, response
        job_id = response['id']
        print(f'Real Core job submitted: {job_id}', flush=True)
        stream = await read_stream(job_id, timeout=135)
        stages = [item['stage'] for item in stream]
        print(f'Real Core stages: {stages}', flush=True)
        assert 'initial_geometry' in stages, 'No feasible initial geometry was produced'
        assert 'post_processed_geometry' in stages and 'openings_geometry' in stages
        assert 'architectural_evaluation' in stages
        terminal = stream[-1]
        assert terminal['payload']['result_available'], f'No acceptable result: {terminal}'
        status, result = await call('GET', terminal['payload']['result_url'])
        assert status == 200 and result['floor_plan']['rooms'] and result['floor_plan']['walls']
        assert result['evaluations'] and result['floor_plan']['placement']
        assert stream[-2]['stage'] == 'selected_floor_plan'
        print(f"Real HTTP/SSE/Core check: score={result['score']:.2f}, rooms={len(result['floor_plan']['rooms'])}, termination={result['termination']}", flush=True)
    finally:
        manager.close()


if __name__ == '__main__':
    multiprocessing.freeze_support()
    asyncio.run(main())
