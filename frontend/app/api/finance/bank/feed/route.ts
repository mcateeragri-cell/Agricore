import { NextResponse } from "next/server";
export async function POST(){return NextResponse.json({error:"Sandbox imports disabled pending isolated test environment."},{status:503});}
