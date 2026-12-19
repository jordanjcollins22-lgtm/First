"use client";

import dynamic from "next/dynamic";

// mapbox-gl touches `window` on import, so the map never renders on the server.
export const StormMapLoader = dynamic(() => import("./storm-map").then((m) => m.StormMap), { ssr: false });
