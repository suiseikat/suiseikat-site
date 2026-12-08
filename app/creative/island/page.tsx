"use client";
import {useState} from "react";
import {Globe2,Monitor} from "lucide-react";
import SoloIsland from "@/components/creative/solo-island";
import OnlineIsland from "@/components/creative/online-island";
import "../studio.css";
export default function Island(){const [mode,setMode]=useState<"online"|"solo">("online");return <><div className="island-mode-switch" role="group" aria-label="选择联机或单人模式"><button aria-pressed={mode==="online"} onClick={()=>setMode("online")}><Globe2 size={14}/>联机群岛</button><button aria-pressed={mode==="solo"} onClick={()=>setMode("solo")}><Monitor size={14}/>本机单人</button></div>{mode==="online"?<OnlineIsland/>:<SoloIsland/>}</>;}
