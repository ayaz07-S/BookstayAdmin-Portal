import { Suspense } from "react";
import Demo from "./demo";
import "./demo.css";

export default function DemoPage() {
  return <Suspense fallback={<main>Loading demo…</main>}><Demo /></Suspense>;
}
