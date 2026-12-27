import { addVertex, changeBoundary, initialLand, moveVertex, removeVertex, scaleArea, type LandDocument, type LandLimits, type Road } from "./geometry.ts";
import type { Point } from "../visualization/floor-plan";
import type { SpatialResult } from "./api";

export interface LandState { doc: LandDocument; selectedVertex: number | null; selectedEdge: number | null; previewEdge: number | null; pickingRoad: boolean; result: SpatialResult | null; review: boolean; feedback: string | null }
export const initialState: LandState = {doc:initialLand,selectedVertex:null,selectedEdge:null,previewEdge:null,pickingRoad:false,result:null,review:false,feedback:null};
type Action =
 | {type:"restore"; doc:LandDocument; result:SpatialResult} | {type:"select"; index:number} | {type:"selectEdge"; index:number} | {type:"preview"; index:number|null} | {type:"pick"; active:boolean}
 | {type:"move";index:number;point:Point;limits:LandLimits} | {type:"add";limits:LandLimits} | {type:"remove";limits:LandLimits} | {type:"area";target:number;limits:LandLimits}
 | {type:"road";road:Road} | {type:"removeRoad"} | {type:"result";result:SpatialResult;input:string} | {type:"edit"} | {type:"feedback";message:string|null};
export function landReducer(state: LandState, action: Action): LandState {
  switch(action.type) {
    case "restore": return {...initialState,doc:action.doc,result:action.result};
    case "select": return {...state,selectedVertex:action.index,selectedEdge:null,feedback:null};
    case "selectEdge": return {...state,selectedEdge:action.index,selectedVertex:null,previewEdge:null};
    case "preview": return state.previewEdge===action.index ? state : {...state,previewEdge:action.index};
    case "pick": return {...state,pickingRoad:action.active,previewEdge:null,feedback:null};
    case "feedback": return {...state,feedback:action.message};
    case "edit": return {...state,review:false,feedback:null};
    case "result": return JSON.stringify(state.doc)===action.input ? {...state,result:action.result,review:true,pickingRoad:false,feedback:null} : state;
    case "road": {
      const old=state.doc.roads[0];
      const same=state.doc.roads.length===1 && old.boundary_edge_index===action.road.boundary_edge_index && old.role===action.road.role && old.road_type===action.road.road_type;
      return {...state,doc:same?state.doc:{...state.doc,roads:[action.road]},result:same?state.result:null,selectedEdge:action.road.boundary_edge_index,selectedVertex:null,pickingRoad:false,previewEdge:null,feedback:null};
    }
    case "removeRoad": return {...state,doc:{...state.doc,roads:[]},result:null,selectedEdge:null,feedback:null};
    case "move": case "add": case "remove": case "area": {
      const next=action.type==="move"?moveVertex(state.doc.boundary,action.index,action.point,action.limits):action.type==="add"?addVertex(state.doc.boundary,action.limits):action.type==="remove"?removeVertex(state.doc.boundary,state.selectedVertex ?? -1,action.limits):scaleArea(state.doc.boundary,action.target,action.limits);
      if(!next) return {...state,feedback:action.type==="move"?"Move rejected: the boundary must stay valid.":"That change would create an invalid boundary."};
      const doc=changeBoundary(state.doc,next);
      if(doc===state.doc) return state.feedback?{...state,feedback:null}:state;
      return {...state,doc,result:null,selectedVertex:action.type==="remove"||action.type==="add"?null:state.selectedVertex,selectedEdge:null,previewEdge:null,pickingRoad:false,feedback:state.doc.roads.length?"Boundary changed; place the entry road again.":null};
    }
  }
}
