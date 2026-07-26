/**
 * Templates HTML de e-mail — sem stack trace ou detalhes internos.
 */

export function buildSuccessEmail(
  videoFilename: string,
  platformUrl: string,
  downloadUrl?: string,
): {
  subject: string;
  html: string;
} {
  // Botão de download direto do ZIP quando há link pré-assinado; senão, só a plataforma.
  const downloadButton = downloadUrl
    ? `<a href="${escapeHtml(downloadUrl)}"
           style="background: #38a169; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin-right: 8px;">
          Baixar ZIP
        </a>`
    : '';
  const expiryNote = downloadUrl
    ? `<p style="color: #718096; font-size: 12px;">O link de download direto expira em 15 minutos; depois, baixe pela plataforma.</p>`
    : '';

  return {
    subject: `FIAP X — Seu video "${videoFilename}" foi processado com sucesso`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2d3748;">Processamento concluido!</h2>
        <p>O video <strong>${escapeHtml(videoFilename)}</strong> foi processado com sucesso.</p>
        <p>Os frames extraidos ja estao disponiveis para download.</p>
        <p style="margin-top: 24px;">
          ${downloadButton}
          <a href="${escapeHtml(platformUrl)}"
             style="background: #3182ce; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
            Acessar plataforma
          </a>
        </p>
        ${expiryNote}
        <p style="color: #718096; font-size: 12px; margin-top: 32px;">
          FIAP X — Sistema de Processamento de Videos
        </p>
      </div>
    `,
  };
}

export function buildFailureEmail(
  videoFilename: string,
  friendlyReason: string,
): { subject: string; html: string } {
  return {
    subject: `FIAP X — Falha no processamento do video "${videoFilename}"`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #e53e3e;">Falha no processamento</h2>
        <p>Infelizmente o processamento do video <strong>${escapeHtml(videoFilename)}</strong> nao foi concluido.</p>
        <p><strong>Motivo:</strong> ${escapeHtml(friendlyReason)}</p>
        <p>Voce pode tentar reprocessar o video pela plataforma ou entrar em contato com o suporte.</p>
        <p style="color: #718096; font-size: 12px; margin-top: 32px;">
          FIAP X — Sistema de Processamento de Videos
        </p>
      </div>
    `,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
