import { createRoot } from "react-dom/client";
import { demo } from "../shared/demo";
import "./styles.css";

function App() {
  return (
    <>
      <header className="bg-[#242B23] px-6 py-4 font-semibold text-[#C4D98B]">FinSight AI</header>
      <main className="mx-auto max-w-4xl px-6 py-12">
        <h1 className="text-3xl font-semibold tracking-tight">{demo.company}</h1>
        <p className="mt-3 text-[#666D62]">Synthetic GBP accounting records · January 2025 to December 2026</p>
      </main>
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing application mount point.");
createRoot(root).render(<App />);
