import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
export async function GET(req:NextRequest){
 const code=req.nextUrl.searchParams.get("code");
 const url=new URL("/portal",req.url);
 if(!code){url.searchParams.set("error","link");return NextResponse.redirect(url);}
 const auth=await createSupabaseServerClient();
 const {error}=await auth.auth.exchangeCodeForSession(code);
 if(error) url.searchParams.set("error","link");
 return NextResponse.redirect(url);
}
