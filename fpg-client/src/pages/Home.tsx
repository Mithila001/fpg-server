import { Link } from "react-router-dom";
import HomeGenerationShowcase from "./HomeGenerationShowcase";
import "./home.css";

const coreUrl = "https://github.com/Mithila001/fpg-core";

const capabilities = [
  ["Spatial preparation", "Define a land boundary and its entry road, or start with direct building dimensions."],
  ["Layout generation", "Explore room arrangements through spatial search, constraint solving and geometric refinement."],
  ["Plan evaluation", "Inspect generated layouts in 2D and 3D, including walking routes and estimated natural ventilation."],
];

export default function Home() {
  return (
    <div className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-intro">
          <p className="home-label">Residential space planning</p>
          <h1 id="home-title">Floor plan generation<br />and analysis.</h1>
          <div className="home-lead">
            <p>Generate residential floor plans from land boundaries, room requirements and architectural constraints.</p>
            <p>The system explores different room arrangements, refines their geometry and evaluates how the resulting spaces work together.</p>
          </div>
          <div className="home-actions">
            <Link className="home-workspace-link" to="/workspace">
              Open workspace
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                <path d="M3 10h13m-5-5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            <a className="home-core-link" href={coreUrl}>View FPG Core</a>
          </div>
        </div>
        <HomeGenerationShowcase />
      </section>
      <section className="home-capabilities" aria-label="Planning capabilities">
        {capabilities.map(([title, description]) => (
          <div key={title}>
            <h2>{title}</h2>
            <p>{description}</p>
          </div>
        ))}
      </section>
      <footer className="home-footer">
        <p>Powered by <a href={coreUrl}>FPG Core</a></p>
        <p>For early-stage residential planning, not construction drawings.</p>
      </footer>
    </div>
  );
}
