import assert from "node:assert/strict";
import { alignCompatibleBoundary } from "../src/visualization/provisional-boundaries.ts";

const rect=(x,y,w,h)=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const source=rect(10,20,40,30),translated=rect(14,23,40,30);
assert.deepEqual(alignCompatibleBoundary(source,translated,200),translated,"compatible rectangles retain point correspondence");
assert.deepEqual(alignCompatibleBoundary(source,[...translated.slice(2),...translated.slice(0,2)],200),translated,"cyclic vertex shifts are aligned");
assert.equal(alignCompatibleBoundary(source,[...translated].reverse(),200),null,"winding changes use replacement");
assert.equal(alignCompatibleBoundary(source,[...translated,{x:14,y:38}],200),null,"topology changes use replacement");
assert.equal(alignCompatibleBoundary(source,rect(110,120,40,30),200),null,"distant ID reuse does not morph");
const notch=[{x:10,y:20},{x:50,y:20},{x:50,y:50},{x:30,y:50},{x:30,y:40},{x:10,y:40}];
assert.equal(alignCompatibleBoundary(notch,rect(10,20,40,30),200),null,"changed concavity uses replacement");
console.log("Provisional boundary compatibility checks passed.");
