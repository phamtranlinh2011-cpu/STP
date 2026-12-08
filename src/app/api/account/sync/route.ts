import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
export const runtime="nodejs";
export async function POST(request:Request){try{const header=request.headers.get("authorization")||"";const token=header.startsWith("Bearer ")?header.slice(7):"";if(!token)return NextResponse.json({message:"Unauthorized"},{status:401});const decoded=await adminAuth().verifyIdToken(token);if(decoded.email_verified){await adminDb().collection("users").doc(decoded.uid).set({status:"active",emailVerifiedAt:FieldValue.serverTimestamp()},{merge:true});}return NextResponse.json({ok:true});}catch{return NextResponse.json({message:"Unauthorized"},{status:401});}}
