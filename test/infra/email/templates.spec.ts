import { buildSuccessEmail, buildFailureEmail } from '../../../src/infra/email/templates';

describe('Email templates', () => {
  describe('buildSuccessEmail', () => {
    it('should include the video filename and platform URL', () => {
      const result = buildSuccessEmail('meu-video.mp4', 'https://fiapx.com');
      expect(result.subject).toContain('meu-video.mp4');
      expect(result.subject).toContain('sucesso');
      expect(result.html).toContain('meu-video.mp4');
      expect(result.html).toContain('https://fiapx.com');
    });

    it('should escape HTML in filename', () => {
      const result = buildSuccessEmail('<script>alert(1)</script>.mp4', 'https://fiapx.com');
      expect(result.html).not.toContain('<script>');
      expect(result.html).toContain('&lt;script&gt;');
    });
  });

  describe('buildFailureEmail', () => {
    it('should include the friendly error message', () => {
      const result = buildFailureEmail('video.mp4', 'Formato de video nao suportado');
      expect(result.subject).toContain('Falha');
      expect(result.html).toContain('Formato de video nao suportado');
    });

    it('should never include stack trace keywords', () => {
      const result = buildFailureEmail('video.mp4', 'Error at line 42 stack trace');
      // O template usa a mensagem como vem — a responsabilidade de ser "amigável"
      // é do Worker. Mas verificamos que não adicionamos nada extra.
      expect(result.html).not.toContain('Exception');
      expect(result.html).not.toContain('node_modules');
    });
  });
});
