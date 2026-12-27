import { Link } from "react-router-dom";

const concepts = [
  { number: "01", title: "Define the site", text: "Draw the land and attach its entry road. Setbacks establish the usable area." },
  { number: "02", title: "Explore layouts", text: "Room requirements guide a search for promising spatial hint maps." },
  { number: "03", title: "Solve and refine", text: "Constraint solving places rooms. Refinement, openings and scoring produce the best eligible plan." },
];

export default function Home() {
  return <div className="home">
    <section className="home-intro" aria-labelledby="home-title"><div className="home-inner">
      <p className="eyebrow">Floor Plan Gen / Spatial planning</p>
      <h1 id="home-title">From land<br /> to floor plan.</h1>
      <p className="home-lead">Define your land and room requirements. Watch a floor plan take shape.</p>
      <Link className="primary-link" to="/workspace">Open workspace <span aria-hidden="true">?</span></Link>
      <p className="home-note">Concept layouts, not construction drawings.</p>
    </div></section>
    <section className="home-details" aria-labelledby="concept-title"><div className="home-inner details-grid">
      <div><p className="eyebrow">The approach</p><h2 id="concept-title">A plan built by constraints.</h2><p className="details-lead">Spatial search and constraint solving turn your requirements into residential layouts.</p></div>
      <ol className="concepts">{concepts.map(({ number, title, text }) => <li key={number}><span aria-hidden="true">{number}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
    </div></section>
  </div>;
}
