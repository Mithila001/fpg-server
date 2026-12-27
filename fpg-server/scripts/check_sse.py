"""HTTP/SSE integration using a spawned simulated worker and real job manager."""
import asyncio
import copy
import json
import multiprocessing
import time

from app.application.contracts import ProgressEvent, ProgressKind, TerminationReason
from app.application.jobs import GenerationJobManager, JobState, QueueFullError
from app.configuration import JobConfiguration, GenerationPolicyConfiguration, load_configuration
from app.main import app
from scripts.check_http_api import call, sample_result
from scripts.verification_scenarios import representative_generation_input
from app.application.contracts import GenerationJobRequirements


def worker(request, deadline, connection, events, policy):
    selected = sample_result()
    selected.number = 1
    selected.score = 85
    selected.result.value.final_available_floor_plan.rooms[0].name = 'Selected'
    earlier = selected.result.value.final_available_floor_plan
    later = copy.deepcopy(earlier)
    later.rooms[0].name = 'Later'
    def emit(event):
        events.send(event)
        time.sleep(.035)
    emit(ProgressEvent(ProgressKind.RUN_STARTED, 1))
    emit(ProgressEvent(ProgressKind.PREPROCESSING, 1, outcome='completed'))
    emit(ProgressEvent(ProgressKind.SOLVER_ATTEMPT, 1, 1, 'infeasible'))
    emit(ProgressEvent(ProgressKind.RUN_OUTCOME, 1, outcome='infeasible_requirements'))
    emit(ProgressEvent(ProgressKind.RETRY, 2))
    emit(ProgressEvent(ProgressKind.RUN_STARTED, 2))
    emit(ProgressEvent(ProgressKind.INITIAL_GEOMETRY, 2, geometry=earlier))
    emit(ProgressEvent(ProgressKind.REFINEMENT, 2, 1, 'feasible'))
    emit(ProgressEvent(ProgressKind.REFINED_GEOMETRY, 2, 1, geometry=earlier))
    emit(ProgressEvent(ProgressKind.POST_PROCESSED_GEOMETRY, 2, geometry=earlier))
    emit(ProgressEvent(ProgressKind.OPENINGS_GEOMETRY, 2, geometry=earlier))
    emit(ProgressEvent(ProgressKind.EVALUATION, 2, outcome='completed', score=85))
    emit(ProgressEvent(ProgressKind.QUALITY, 2, outcome='acceptable', score=85))
    connection.send(('checkpoint', selected))
    connection.recv()
    emit(ProgressEvent(ProgressKind.RETRY, 3))
    emit(ProgressEvent(ProgressKind.RUN_STARTED, 3))
    emit(ProgressEvent(ProgressKind.INITIAL_GEOMETRY, 3, geometry=later))
    events.send(('finished', (TerminationReason.BUDGET_EXHAUSTED, None, None)))
    connection.recv()


def sleeping_worker(request, deadline, connection, events, policy):
    events.send(ProgressEvent(ProgressKind.RUN_STARTED, 1))
    time.sleep(15)


def flood_worker(request, deadline, connection, events, policy):
    for number in range(150):
        events.send(ProgressEvent(ProgressKind.SOLVER_ATTEMPT, 1, number, 'started'))
    events.send(('finished', (TerminationReason.ERROR, None, 'simulated error')))
    connection.recv()


def production_wrapper_worker(request, deadline, connection, events, policy):
    from types import MappingProxyType
    import app.application.jobs as jobs
    from app.application.contracts import GenerationJobResult

    def simulated_generation(request, *, progress, checkpoint, deadline, retain_runs, policy):
        selected = sample_result()
        selected.number = 1
        selected.frozen = MappingProxyType({'nested': MappingProxyType({'value': 1})})
        selected.result.error = None
        for index in range(5):
            progress(ProgressEvent(ProgressKind.REFINED_GEOMETRY, 1, index + 1,
                                   geometry=selected.result.value.final_available_floor_plan))
        checkpoint(selected)
        progress(ProgressEvent(ProgressKind.QUALITY, 1, outcome='target_reached', score=90))
        return GenerationJobResult(policy, 6, (selected,), selected, TerminationReason.TARGET_REACHED)

    jobs.generate_job = simulated_generation
    jobs._worker(request, deadline, connection, events, policy)


async def disconnect_stream(job_id):
    disconnected = asyncio.Event()
    sent_request = False
    async def receive():
        nonlocal sent_request
        if not sent_request:
            sent_request = True
            return {'type':'http.request', 'body':b'', 'more_body':False}
        await disconnected.wait()
        return {'type':'http.disconnect'}
    async def send(message):
        if message['type'] == 'http.response.body' and message.get('body'):
            disconnected.set()
    path = f'/generation/jobs/{job_id}/events'
    scope = {'type':'http','asgi':{'version':'3.0','spec_version':'2.3'},'http_version':'1.1','method':'GET',
             'scheme':'http','path':path,'raw_path':path.encode(),'query_string':b'', 'headers':[],
             'client':('test',1),'server':('test',80),'root_path':''}
    await asyncio.wait_for(app(scope, receive, send), timeout=5)


async def read_stream(job_id, timeout=10):
    messages = []
    received = False
    async def receive():
        nonlocal received
        if not received:
            received = True
            return {'type': 'http.request', 'body': b'', 'more_body': False}
        await asyncio.sleep(timeout + 5)
        return {'type': 'http.disconnect'}
    async def send(message):
        messages.append(message)
    path = f'/generation/jobs/{job_id}/events'
    scope = {'type':'http','asgi':{'version':'3.0','spec_version':'2.3'},'http_version':'1.1','method':'GET',
             'scheme':'http','path':path,'raw_path':path.encode(),'query_string':b'', 'headers':[],
             'client':('test',1),'server':('test',80),'root_path':''}
    await asyncio.wait_for(app(scope, receive, send), timeout=timeout)
    assert next(m['status'] for m in messages if m['type'] == 'http.response.start') == 200
    frames = b''.join(m.get('body', b'') for m in messages if m['type'] == 'http.response.body').decode().split('\n\n')
    return [json.loads(next(line[6:] for line in frame.splitlines() if line.startswith('data: ')))
            for frame in frames if 'data: ' in frame]


async def main():
    config = load_configuration()
    manager = GenerationJobManager(settings=JobConfiguration(1, 1, 30),
        policy=GenerationPolicyConfiguration(8, 600, 80, 90), worker_target=worker)
    app.state.server_configuration = config
    app.state.generation_jobs = manager
    body = {'floor_limits':{'max_width':160,'max_length':120}, 'aspect_ratio':'4:3',
            'rooms':[{'room_type':x} for x in ('bedroom','bathroom','living_room','kitchen')], 'budget_seconds':8}
    try:
        status, accepted = await call('POST','/generation/jobs',body)
        assert status == 202
        job_id = accepted['id']
        events = await read_stream(job_id)
        stages = [item['stage'] for item in events]
        for name in ('run_started','requirements_preprocessing','solver_attempt','run_outcome','additional_run',
                     'initial_geometry','refined_geometry','post_processed_geometry','openings_geometry',
                     'architectural_evaluation','quality_assessment','selected_floor_plan'):
            assert name in stages, (name, stages)
        assert sum(item['stage'] == 'run_started' for item in events) == 3
        assert next(item for item in events if item['stage'] == 'quality_assessment')['outcome'] == 'acceptable'
        geometries = [item for item in events if item['type'] == 'geometry']
        assert geometries[-2]['payload']['rooms'][0]['name'] == 'Later'
        assert geometries[-1]['payload']['rooms'][0]['name'] == 'Selected' and geometries[-1]['payload']['selected']
        terminal = events[-1]
        assert terminal['type'] == 'terminal' and terminal['outcome'] == 'acceptable_fallback'
        assert terminal['payload']['result_url'] == f'/generation/jobs/{job_id}/result'
        status, result = await call('GET', terminal['payload']['result_url'])
        assert status == 200 and result['floor_plan']['rooms'][0]['name'] == 'Selected'
        reconnect = await read_stream(job_id)
        assert [item['type'] for item in reconnect] == ['geometry', 'terminal']
        assert not manager._subscriptions
        print('SSE integrated simulated checks: OK')
    finally:
        manager.close()

    manager = GenerationJobManager(settings=JobConfiguration(1, 1, 30),
        policy=GenerationPolicyConfiguration(4, 600, 80, 90), worker_target=sleeping_worker)
    app.state.generation_jobs = manager
    try:
        job = manager.submit(GenerationJobRequirements(representative_generation_input(), 3))
        await disconnect_stream(job)
        assert not manager._subscriptions and manager.get(job).state in (JobState.QUEUED, JobState.RUNNING)
        subscriptions = [manager.subscribe(job)[1] for _ in range(32)]
        status, error = await call('GET', f'/generation/jobs/{job}/events')
        assert status == 503 and error['code'] == 'stream_capacity'
        for subscription in subscriptions:
            manager.unsubscribe(job, subscription)
        assert manager.cancel(job)
        cancelled = await read_stream(job)
        assert cancelled[-1]['payload']['state'] == 'cancelled'
        timeout_job = manager.submit(GenerationJobRequirements(representative_generation_input(), 2))
        timed = await read_stream(timeout_job)
        assert timed[-1]['outcome'] == 'budget_exhausted' and not timed[-1]['payload']['result_available']
        status, error = await call('GET', '/generation/jobs/missing/events')
        assert status == 404 and error['code'] == 'job_not_found'
    finally:
        manager.close()

    manager = GenerationJobManager(settings=JobConfiguration(1, 1, 30),
        policy=GenerationPolicyConfiguration(6, 600, 80, 90), worker_target=flood_worker)
    app.state.generation_jobs = manager
    try:
        job = manager.submit(GenerationJobRequirements(representative_generation_input(), 6))
        _, subscription, _ = manager.subscribe(job)
        for _ in range(300):
            if manager.get(job).state is JobState.FAILED:
                break
            await asyncio.sleep(.02)
        assert manager.get(job).state is JobState.FAILED
        assert subscription.qsize() <= 32
        updates = []
        while not subscription.empty():
            updates.append(subscription.get_nowait())
        assert updates[-1][1].state is JobState.FAILED
        manager.unsubscribe(job, subscription)
        failure = await read_stream(job)
        assert failure[-1]['outcome'] == 'error' and not failure[-1]['payload']['result_available']
    finally:
        manager.close()
    manager = GenerationJobManager(settings=JobConfiguration(1, 1, 30),
        policy=GenerationPolicyConfiguration(6, 600, 80, 90), worker_target=production_wrapper_worker)
    app.state.generation_jobs = manager
    try:
        job = manager.submit(GenerationJobRequirements(representative_generation_input(), 6))
        actual = await read_stream(job)
        assert sum(item['stage'] == 'refined_geometry' for item in actual) == 5
        assert actual[-1]['outcome'] == 'target_reached'
        assert manager.get(job).selected.frozen['nested']['value'] == 1
    finally:
        manager.close()
    print('SSE resource and terminal checks: OK')


if __name__ == '__main__':
    multiprocessing.freeze_support()
    asyncio.run(main())
