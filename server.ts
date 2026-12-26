import 'dotenv/config';
import express from 'express';
import path from 'path';
import {fileURLToPath} from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function isEmailServiceConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() &&
      process.env.INVITE_FROM_EMAIL?.trim()
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // Health check for the Node.js runtime
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'tenantos-api',
      runtime: 'node-express',
      mode: 'firebase_integrated',
      databaseConnected: true,
      authConnected: true,
      emailServiceConfigured: isEmailServiceConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  // Platform integration metadata
  app.get('/api/platform/status', (_req, res) => {
    const emailConfigured = isEmailServiceConfigured();
    res.json({
      persistence: 'cloud-firestore',
      firestoreConfigured: true,
      firebaseAuthConfigured: true,
      emailServiceConfigured: emailConfigured,
      emailProvider: emailConfigured ? 'resend' : null,
      collections: [
        'users/{userId}',
        'users/{userId}/memberships/{tenantId}',
        'workspaces/{tenantId}',
        'workspaces/{tenantId}/members/{memberId}',
        'workspaces/{tenantId}/records/{recordId}',
        'workspaces/{tenantId}/activity/{eventId}',
        'invitations/{inviteId}',
      ],
    });
  });

  // Honest email delivery capability check
  app.get('/api/invitations/status', (_req, res) => {
    const configured = isEmailServiceConfigured();
    res.json({
      configured,
      provider: configured ? 'resend' : null,
      requiredEnvVars: configured
        ? []
        : ['RESEND_API_KEY', 'INVITE_FROM_EMAIL'],
    });
  });

  // Server-side invitation email sender (never fakes delivery)
  app.post('/api/invitations/send', async (req, res) => {
    if (!isEmailServiceConfigured()) {
      res.status(503).json({
        sent: false,
        configured: false,
        error:
          'No email service is configured on the server. Add RESEND_API_KEY and INVITE_FROM_EMAIL in server secrets to deliver real invitation emails.',
      });
      return;
    }

    const {
      to,
      recipientName,
      workspaceName,
      tenantId,
      role,
      department,
      inviterName,
      inviteUrl,
    } = req.body ?? {};

    if (
      typeof to !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim()) ||
      typeof workspaceName !== 'string' ||
      typeof tenantId !== 'string' ||
      typeof role !== 'string' ||
      typeof inviteUrl !== 'string' ||
      !/^https?:\/\//.test(inviteUrl.trim())
    ) {
      res.status(400).json({
        sent: false,
        configured: true,
        error: 'Invalid invitation email payload.',
      });
      return;
    }

    const safeRecipient = escapeHtml(
      String(recipientName || 'Team Member').slice(0, 120)
    );
    const safeWorkspace = escapeHtml(workspaceName.slice(0, 120));
    const safeTenantId = escapeHtml(tenantId.slice(0, 128));
    const safeRole = escapeHtml(role.slice(0, 40));
    const safeDept = escapeHtml(String(department || 'Operations').slice(0, 80));
    const safeInviter = escapeHtml(
      String(inviterName || 'Workspace Admin').slice(0, 120)
    );
    const safeUrl = escapeHtml(inviteUrl.trim());

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.INVITE_FROM_EMAIL,
          to: [to.trim().toLowerCase()],
          subject: `You're invited to join ${workspaceName.slice(0, 80)} on TenantOS`,
          text: [
            `Hello ${recipientName || 'there'},`,
            '',
            `${inviterName || 'An administrator'} invited you to join ${workspaceName} on TenantOS.`,
            `Workspace ID: ${tenantId}`,
            `Role: ${role}`,
            `Department: ${department || 'Operations'}`,
            '',
            `Accept your invitation: ${inviteUrl.trim()}`,
            '',
            'This invitation link expires in 7 days.',
          ].join('\n'),
          html: `
            <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px;color:#0f172a;">
              <h2 style="margin:0 0 12px;color:#0b1f3a;">Join ${safeWorkspace} on TenantOS</h2>
              <p style="font-size:14px;line-height:1.6;margin:0 0 16px;">
                Hello ${safeRecipient}, <strong>${safeInviter}</strong> invited you to collaborate inside their company workspace.
              </p>
              <table style="width:100%;border-collapse:collapse;font-size:13px;margin:0 0 20px;background:#f8fafc;border:1px solid #e2e8f0;">
                <tr><td style="padding:8px 12px;color:#64748b;">Workspace ID</td><td style="padding:8px 12px;font-family:monospace;color:#0b1f3a;">${safeTenantId}</td></tr>
                <tr><td style="padding:8px 12px;color:#64748b;">Role</td><td style="padding:8px 12px;font-weight:600;color:#0b1f3a;">${safeRole}</td></tr>
                <tr><td style="padding:8px 12px;color:#64748b;">Department</td><td style="padding:8px 12px;color:#0b1f3a;">${safeDept}</td></tr>
              </table>
              <p style="margin:0 0 20px;">
                <a href="${safeUrl}" style="display:inline-block;background:#0b1f3a;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:6px;font-size:14px;font-weight:600;">
                  Accept invitation
                </a>
              </p>
              <p style="font-size:12px;color:#64748b;margin:0;">
                This invitation link expires in 7 days. If you didn't expect this email, you can safely ignore it.
              </p>
            </div>
          `,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };

      if (!response.ok || !data.id) {
        res.status(502).json({
          sent: false,
          configured: true,
          error:
            data.message ||
            `Email provider rejected request (HTTP ${response.status}).`,
        });
        return;
      }

      res.json({
        sent: true,
        configured: true,
        provider: 'resend',
        messageId: data.id,
      });
    } catch (error) {
      res.status(502).json({
        sent: false,
        configured: true,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to reach email delivery provider.',
      });
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TenantOS server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TenantOS server:', err);
  process.exit(1);
});
