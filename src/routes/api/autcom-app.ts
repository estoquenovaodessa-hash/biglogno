import { createFileRoute } from "@tanstack/react-router";
export const Route=createFileRoute("/api/autcom-app")({server:{handlers:{
  POST:async ({request})=>{
    const {responderApp}=await import("@/lib/autcom-app.server");
    return responderApp(request);
  }
}}});
