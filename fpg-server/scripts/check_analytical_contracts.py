"""Check analytical API mappings against Core contracts without running generation."""
from types import SimpleNamespace as NS

from fpg_core.domain import Point, Polygon, RoomType
from fpg_core.floor_plan_ventilation.config import OpeningCategory, WindDirection
from fpg_core.floor_plan_ventilation.contracts import (
    AirflowNode, AirflowConnection, NodeKind, ConnectionFlowResult, DirectedAirflow,
    RoomPhysicalMetrics, NodePhysicalMetrics, MetricAvailability, AggregateMetricSummary,
    AggregateMetricStatus, DirectionalRoomMetrics, AggregatedRoomPhysicalMetrics,
)
from fpg_core.floor_plan_scoring.evaluators.natural_ventilation import (
    NaturalVentilationEvaluation, NaturalVentilationScoringConfig, VentilationEvaluationStatus,
    RoomVentilationEvaluation, DirectionalRoomVentilationScore,
)
from fpg_core.floor_plan_ventilation.contracts import DirectionAnalysisStatus
from app.api.mapping import visualization


def main():
    metrics = dict(room_id='bedroom-1', room_type=RoomType.BEDROOM, volume_m3=24.0,
        incoming_airflow_m3_s=0.1, outgoing_airflow_m3_s=0.1, direct_outdoor_inflow_m3_s=0.05,
        enclosed_room_inflow_m3_s=0.05, outgoing_exterior_airflow_m3_s=0.1, total_ach=15.0,
        direct_outdoor_ach=7.5, mean_air_age_s=float('inf'), age_based_ach=0.0,
        incoming_source_fractions=((RoomType.HALLWAY, 0.5),), outgoing_source_fractions=(),
        metric_status=MetricAvailability.AVAILABLE, air_age_status=MetricAvailability.STAGNANT,
        source_status=MetricAvailability.AVAILABLE)
    room_metrics = RoomPhysicalMetrics(section_node_ids=('node-1',), **metrics)
    node_metrics = NodePhysicalMetrics(node_id='node-1', **metrics)
    shape = Polygon((Point(0, 0), Point(20, 0), Point(20, 20), Point(0, 20)))
    node = AirflowNode('node-1', NodeKind.ROOM, 'bedroom-1', RoomType.BEDROOM, shape, 24, 4)
    connection = AirflowConnection('door-1', 'node-1', 'outside', OpeningCategory.GENERAL_WINDOW,
        'window-1', 1, 1, 1, 0.5, 0.5, 0.6, None, 0, WindDirection.FRONT,
        (Point(0, 0), Point(10, 0)))
    flow = ConnectionFlowResult('door-1', 'node-1', 'outside', 0.5, 1, -0.1, True)
    directed = DirectedAirflow('door-1', 'outside', 'node-1', 0.1, 'window-1', False, True)
    summary = AggregateMetricSummary(None, None, None, None, None, 1, AggregateMetricStatus.COMPLETE, True, True)
    aggregate = AggregatedRoomPhysicalMetrics('bedroom-1', RoomType.BEDROOM, ('node-1',),
        (('node-1', shape),), (DirectionalRoomMetrics(WindDirection.FRONT, 1, room_metrics),),
        (('mean_air_age_s', summary),), (), (WindDirection.FRONT,), (), AggregateMetricStatus.COMPLETE)
    direction_score = DirectionalRoomVentilationScore(WindDirection.FRONT, 1, DirectionAnalysisStatus.COMPLETE,
        0, 4, 0, False, MetricAvailability.STAGNANT, room_metrics)
    scored = RoomVentilationEvaluation('bedroom-1', RoomType.BEDROOM, True, 4, 1,
        (direction_score,), 0, 0, WindDirection.FRONT, 0, (), (WindDirection.FRONT,), (), 0, True, ())
    physical = NS(status='complete', airflows=(directed,), nodes=(node_metrics,), rooms=(room_metrics,))
    direction = NS(wind_direction=WindDirection.FRONT, weight=1, status=DirectionAnalysisStatus.COMPLETE,
        pressure_solution=NS(connections=(flow,)), physical_metrics=physical)
    analysis = NS(status='complete', scenario='normal_use', ventilation_config=NS(ceiling_height_m=2.8,
        reference_wind_speed_mps=2), directional_weights=((WindDirection.FRONT, 1),),
        prepared_network=NS(nodes=(node,), connections=(connection,)), directions=(direction,),
        rooms=(aggregate,), hallway_sections=())
    evaluation = NaturalVentilationEvaluation(VentilationEvaluationStatus.COMPLETED, 80, 80, 80,
        'bedroom-1', 1, (scored,), analysis, NaturalVentilationScoringConfig(), ())
    data = visualization('natural_ventilation', evaluation).model_dump(mode='json')
    assert data['rooms'][0]['directional_scores'][0]['physical_metrics']['mean_air_age_s'] is None
    assert data['rooms'][0]['directional_scores'][0]['physical_metrics']['air_age_status'] == 'stagnant'
    assert data['analysis']['rooms'][0]['metric_summaries'][0][1]['weighted_mean_unbounded']
    assert data['analysis']['directions'][0]['flows'][0]['airflow_m3_s'] == -0.1
    assert data['analysis']['connections'][0]['geometry'][1]['x'] == 10
    traffic = visualization('architectural_floor_traffic_quality', {'rules': [{'rule': NS(rule_id='r', weight=2),
        'score':90, 'routes':[{'source_id':'a','destination_id':'b','distance':4,'score':90,'points':[(0,0),(4,0)]}]}],
        'heatmap': {'cell_size':2, 'cells':[(0, 0, 1.5)]}}).model_dump(mode='json')
    assert traffic['rules'][0]['weight'] == 2 and traffic['heatmap']['cells'][0] == [0, 0, 1.5]
    privacy = visualization('private_zone_quality', {'routes': [{'rule_id':'r', 'source_id':'a', 'destination_id':'b',
        'distance':None, 'direct_distance':None, 'points':[], 'reason':'unreachable', 'score':0, 'penalty':100,
        'intermediate_rooms':[]}], 'clearance':3}).model_dump(mode='json')
    assert privacy['routes'][0]['distance'] is None and privacy['routes'][0]['reason'] == 'unreachable'
    print('Analytical contract checks: OK')


if __name__ == '__main__':
    main()
