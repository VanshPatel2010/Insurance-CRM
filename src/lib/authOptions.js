import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/mongodb';
import Agent from '@/models/Agent';
import { authAllowed } from '@/server/authSecurity';

/** @type {import('next-auth').NextAuthOptions} */
export const authOptions = {
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email:    { label: 'Email',    type: 'email'    },
        password: { label: 'Password', type: 'password' },
      },

      async authorize(credentials, req) {
        const { email, password } = credentials ?? {};

        if (typeof email !== "string" || typeof password !== "string" || !email || !password) return null;
        const normalizedEmail = email.trim().toLowerCase();

        if (!await authAllowed("login", req.headers, normalizedEmail)) {
          throw new Error("Too many login attempts. Please wait 5 minutes.");
        }
        await connectDB();

        const agent = await Agent.findOne({ email: normalizedEmail }).select('+password');
        if (!agent) {
          return null;
        }

        const isMatch = await bcrypt.compare(password, agent.password);
        if (!isMatch) {
          return null;
        }

        if (agent.subscriptionStatus === "suspended") return null;
        if (!agent.isVerified) {
          throw new Error('Please verify your email address to log in.');
        }

        return {
          id:         agent._id.toString(),
          sessionVersion: agent.sessionVersion ?? 0,
          name:       agent.name,
          email:      agent.email,
          agencyName: agent.agencyName,
          isAdmin:    agent.isAdmin,
        };
      },
    }),
  ],

  session: { strategy: 'jwt', maxAge: 8 * 60 * 60 },
  useSecureCookies: process.env.NODE_ENV === 'production' || process.env.NEXTAUTH_URL?.startsWith('https://'),

  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id         = user.id;
        token.sessionVersion = user.sessionVersion;
        token.signedInAt = Date.now();
        token.agencyName = user.agencyName;
        token.isAdmin    = user.isAdmin;
      } else {
        if (!token.id || !Number.isSafeInteger(token.sessionVersion) ||
            !Number.isFinite(token.signedInAt) || Date.now() - token.signedInAt >= 8 * 60 * 60 * 1000)
          throw new Error("Session expired");
        await connectDB();
        const agent = await Agent.findById(token.id)
          .select("isVerified isAdmin subscriptionStatus sessionVersion agencyName").lean();
        if (!agent?.isVerified || agent.subscriptionStatus === "suspended" ||
            (agent.sessionVersion ?? 0) !== token.sessionVersion || !!agent.isAdmin !== !!token.isAdmin) {
          throw new Error("Session expired");
        }
        token.agencyName = agent.agencyName;
      }
      return token;
    },

    async session({ session, token }) {
      if (token && session.user) {
        session.user.id         = token.id;
        session.user.isAdmin    = token.isAdmin;
        session.user.agencyName = token.agencyName;
      }
      return session;
    },

    async redirect({ url, baseUrl }) {
      try {
        const destination = new URL(url, baseUrl);
        if (destination.origin === new URL(baseUrl).origin) return destination.href;
      } catch { /* use the local dashboard */ }
      return `${baseUrl}/dashboard`;
    },
  },

  pages: {
    signIn: '/login',
    error:  '/login',
  },

  secret: process.env.NEXTAUTH_SECRET,
};
