import { agentFields, agentView } from "@/server/agentView";
import { z } from "zod";
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { connectDB } from '@/lib/mongodb';
import Agent from '@/models/Agent';
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';

/**
 * GET /api/admin/agents
 * Fetches all agents with their subscription details
 * Only accessible by admin users
 */
export async function GET(req: NextRequest) {
  try {
    // Check authentication and admin role
    const session = await getServerSession(authOptions);
    if (!session?.user?.isAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin access required' },
        { status: 403 }
      );
    }

    await connectDB();

    // Fetch all agents
    const agents = await Agent.find({})
      .select(agentFields.join(" "))
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json({ agents: agents.map(agentView) }, { status: 200 });
  } catch (error) {
    console.error('Error fetching agents:');
    return NextResponse.json(
      { error: 'Failed to fetch agents' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/admin/agents
 * Updates agent subscription and account status
 * Only accessible by admin users
 */
export async function PUT(req: NextRequest) {
  try {
    // Check authentication and admin role
    const session = await getServerSession(authOptions);
    if (!session?.user?.isAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin access required' },
        { status: 403 }
      );
    }

    const parsed = z.object({
      agentId: z.string().regex(/^[a-f0-9]{24}$/i),
      subscriptionStatus: z.enum(["active", "inactive", "trial", "suspended"]).optional(),
      subscriptionTier: z.enum(["free", "basic", "premium", "enterprise"]).optional(),
      subscriptionEndDate: z.string().refine(v => Number.isFinite(Date.parse(v))).nullable().optional(),
      isAdmin: z.boolean().optional(),
    }).strict().safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid agent update" }, { status: 400 });
    const body = parsed.data;
    const { agentId, subscriptionStatus, subscriptionTier, subscriptionEndDate, isAdmin } = body;

    // Validate required fields
    if (!agentId) {
      return NextResponse.json(
        { error: 'Agent ID is required' },
        { status: 400 }
      );
    }

    await connectDB();

    // Verify agent exists
    const agent = await Agent.findById(new mongoose.Types.ObjectId(agentId));
    if (!agent) {
      return NextResponse.json(
        { error: 'Agent not found' },
        { status: 404 }
      );
    }

    // Update only provided fields
    if (subscriptionStatus !== undefined) {
      agent.subscriptionStatus = subscriptionStatus;
    }
    if (subscriptionTier !== undefined) {
      agent.subscriptionTier = subscriptionTier;
    }
    if (subscriptionEndDate !== undefined) {
      agent.subscriptionEndDate = subscriptionEndDate ? new Date(subscriptionEndDate) : null;
    }
    if (isAdmin !== undefined) {
      agent.isAdmin = isAdmin;
    }

    // If activating subscription, set start date if not already set
    if (subscriptionStatus === 'active' && !agent.subscriptionStartDate) {
      agent.subscriptionStartDate = new Date();
    }

    if (agent.isModified("isAdmin") || agent.isModified("subscriptionStatus")) {
      agent.$inc("sessionVersion", 1);
    }
    await agent.save();

    return NextResponse.json(
      { message: 'Agent updated successfully', agent: agentView(agent) },
      { status: 200 }
    );
  } catch (error) {
    console.error('Error updating agent:');
    return NextResponse.json(
      { error: 'Failed to update agent' },
      { status: 500 }
    );
  }
}
