"""Verify the production HTTP, job, worker, orchestration and SSE path with Core."""
import asyncio
import multiprocessing

from app.main import app
from scripts.check_http_api import call
from scripts.check_sse import read_stream


async def main():
    async with app.router.lifespan_context(app):
        policy = app.state.server_configuration.generation_policy
        spatial_request = {'land_boundary':[{'x':0,'y':0},{'x':192,'y':256},{'x':0,'y':400},{'x':-192,'y':144}],
            'roads':[{'boundary_edge_index':0,'role':'main_entry','road_type':'main_road'}]}
        status, spatial = await call('POST', '/spatial/prepare', spatial_request)
        assert status == 200, spatial
        request = {'floor_limits': {'max_width':160,'max_length':120}, 'aspect_ratio':'4:3',
            'rooms':[{'room_type':kind, 'id':f'{kind}-1', 'requested_size':'medium'}
                     for kind in ('bedroom','bathroom','living_room','kitchen')],
            'placement':spatial['placement']}
        status, response = await call('POST', '/generation/jobs', request)
        assert status == 202, response
        job_id = response['id']
        print(f'Real production job submitted: {job_id}', flush=True)
        stream = await read_stream(job_id, timeout=policy.default_budget_seconds + 30)
        assert stream and stream[-1]['type'] == 'terminal', stream
        terminal = stream[-1]
        status, job = await call('GET', f'/generation/jobs/{job_id}')
        assert status == 200 and job['state'] == terminal['payload']['state']
        assert job['termination'] == terminal['outcome']
        assert job['state'] in ('succeeded', 'unsuccessful'), job
        if terminal['payload']['result_available']:
            assert job['state'] == 'succeeded'
            assert job['termination'] in ('target_reached', 'acceptable_fallback')
            assert terminal['payload']['result_url'] == f'/generation/jobs/{job_id}/result'
            assert stream[-2]['stage'] == 'selected_floor_plan'
            status, result = await call('GET', terminal['payload']['result_url'])
            assert status == 200 and result['floor_plan']['rooms'] and result['floor_plan']['walls']
            assert result['floor_plan']['placement'] and result['evaluations']
            assert result['termination'] == job['termination'] and result['score'] >= policy.minimum_score
            selected = stream[-2]['payload']
            assert selected['selected'] and selected['boundary'] == result['floor_plan']['boundary']
            assert selected['openings'] == result['floor_plan']['openings']
            assert [(room['id'], room['boundary']) for room in selected['rooms']] == [
                (room['id'], room['boundary']) for room in result['floor_plan']['rooms']]
            observed_acceptable = [e['payload']['score'] for e in stream
                if e['stage'] == 'quality_assessment' and e['outcome'] in ('acceptable', 'target_reached')
                and e['payload']['score'] is not None]
            assert not observed_acceptable or result['score'] >= max(observed_acceptable)
            if job['termination'] == 'target_reached':
                assert result['score'] >= policy.desired_score
            print(f"Production result: score={result['score']:.2f}, termination={job['termination']}", flush=True)
        else:
            assert job['state'] == 'unsuccessful' and job['termination'] == 'budget_exhausted'
            status, error = await call('GET', f'/generation/jobs/{job_id}/result')
            assert status == 409 and error['code'] == 'result_unavailable'
            print('Production job exhausted its budget without an acceptable result.', flush=True)
        print(f"Received {len(stream)} SSE events; runs observed: {sorted({e['run'] for e in stream if e['run'] is not None})}", flush=True)


if __name__ == '__main__':
    multiprocessing.freeze_support()
    asyncio.run(main())
