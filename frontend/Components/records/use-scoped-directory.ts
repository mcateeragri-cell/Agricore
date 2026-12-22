"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import type { Scope } from "@/lib/customer-machine-workspace";
export function useScopedDirectory<T>(scopeKey:string,companyId:string,scope:Scope,contextLoading:boolean,load:(companyId:string,scope:Scope)=>Promise<{rows:T[];total:number|null}>) {
 const [state,setState]=useState<{key:string;rows:T[];total:number|null;error:string;loading:boolean}>({key:"",rows:[],total:null,error:"",loading:true});
 const seq=useRef(0);
 const refresh=useCallback(async()=>{
   const req=++seq.current;
   setState({key:scopeKey,rows:[],total:null,error:"",loading:true});
   if(contextLoading)return;
   if(!companyId){setState({key:scopeKey,rows:[],total:null,error:"No active company is available.",loading:false});return;}
   if(scope!==null&&scope.length===0){setState({key:scopeKey,rows:[],total:null,error:"No authorised depot is available.",loading:false});return;}
   try{const {rows,total}=await load(companyId,scope);if(req===seq.current)setState({key:scopeKey,rows,total,error:"",loading:false});}
   catch(e){if(req===seq.current)setState({key:scopeKey,rows:[],total:null,error:e instanceof Error?e.message:"Unable to load records.",loading:false});}
 },[scopeKey,companyId,scope,contextLoading,load]);
 useEffect(()=>{void refresh();return()=>{seq.current++;};},[refresh]);
 return state.key===scopeKey?{...state,refresh}:{rows:[] as T[],total:null,error:"",loading:true,refresh};
}
