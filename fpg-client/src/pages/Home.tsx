import { Link } from "react-router-dom";
import HomeGenerationIllustration from "../features/home/HomeGenerationIllustration";
import "./home.css";

const concepts = [
  { number: "01", title: "Define the site", text: "Draw the land and attach its entry road. Setbacks establish the usable area." },
  { number: "02", title: "Explore layouts", text: "Room requirements guide a search for promising spatial hint maps." },
  { number: "03", title: "Solve and refine", text: "Constraint solving places rooms. Refinement, openings and scoring produce the best eligible plan." },
];

const Home = () => (
  <div className="home-slides min-h-0 flex-1" tabIndex={0} aria-label="Floor Plan Gen overview">
    <section id="home-intro" className="home-slide home-intro bg-slate-950 text-white" aria-labelledby="home-title">
      <div className="home-slide-inner home-hero-layout">
        <div className="min-w-0">
          <h1 id="home-title" className="home-title font-black tracking-tight">
            From land<br className="hidden lg:block" /> to floor plan.
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-slate-300 sm:text-lg">
            Define your land and room requirements. Watch a floor plan take shape.
          </p>
          <Link to="/workspace" className="home-primary mt-8 inline-flex items-center justify-center gap-4 rounded-xl bg-indigo-500 px-6 py-3.5 text-sm font-bold text-white transition-colors hover:bg-indigo-400 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-300">
            Start designing <span aria-hidden="true">→</span>
          </Link>
        </div>
        <HomeGenerationIllustration />
      </div>
      <a href="#generation-concept" className="home-slide-link text-slate-300 hover:text-white">
        How it works <span aria-hidden="true">↓</span>
      </a>
    </section>
    <section id="generation-concept" className="home-slide home-concept bg-slate-50 text-slate-950" aria-labelledby="concept-title">
      <div className="home-slide-inner home-concept-layout">
        <div className="min-w-0">
          <h2 id="concept-title" className="home-concept-title font-black tracking-tight">A plan built by constraints.</h2>
          <p className="mt-5 max-w-md text-base leading-relaxed text-slate-600 sm:text-lg">
            Spatial search and constraint solving turn your requirements into residential layouts.
          </p>
          <Link to="/workspace" className="home-primary mt-7 inline-flex items-center justify-center gap-4 rounded-xl bg-indigo-600 px-6 py-3.5 text-sm font-bold text-white transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600">
            Open workspace <span aria-hidden="true">→</span>
          </Link>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">Concept layouts, not construction drawings.</p>
        </div>
        <ol className="min-w-0 border-y border-slate-200">
          {concepts.map(({ number, title, text }) => (
            <li key={number} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3 border-b border-slate-200 py-5 last:border-b-0 sm:gap-5 sm:py-7">
              <span className="pt-1 text-sm font-bold tabular-nums text-indigo-600" aria-hidden="true">{number}</span>
              <div>
                <h3 className="text-lg font-bold text-slate-900 sm:text-xl">{title}</h3>
                <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-600 sm:text-base">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <a href="#home-intro" className="home-slide-link text-slate-600 hover:text-indigo-700">
        Back to top <span aria-hidden="true">↑</span>
      </a>
    </section>
  </div>
);

export default Home;
