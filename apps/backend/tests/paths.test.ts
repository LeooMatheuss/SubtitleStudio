import { describe, expect, it } from 'vitest';
import { safeExtension, safeJoin, sanitizeDisplayName, stripExtension } from '../src/utils/paths.js';

describe('paths', () => {
  it('safeJoin aceita caminhos internos', () => {
    expect(safeJoin('/base', 'abc', 'file.srt')).toBe('/base/abc/file.srt');
  });

  it('safeJoin rejeita path traversal', () => {
    expect(() => safeJoin('/base', '..', 'etc', 'passwd')).toThrowError('Caminho inválido');
    expect(() => safeJoin('/base', '../../x')).toThrow();
    expect(() => safeJoin('/base', '/etc/passwd')).toThrow();
  });

  it('safeExtension extrai apenas extensões válidas', () => {
    expect(safeExtension('video.MP4')).toBe('.mp4');
    expect(safeExtension('a/b/c.mkv')).toBe('.mkv');
    expect(safeExtension('semext')).toBe('');
    expect(safeExtension('x.exe.sh')).toBe('.sh');
  });

  it('sanitizeDisplayName remove caracteres perigosos', () => {
    expect(sanitizeDisplayName('meu vídeo.mp4')).toBe('meu vídeo.mp4');
    expect(sanitizeDisplayName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeDisplayName('a<b>:c?.mp4')).not.toMatch(/[<>?]/);
    expect(sanitizeDisplayName('..\\..\\x.txt')).toBe('x.txt');
    expect(sanitizeDisplayName('...')).toBe('arquivo');
  });

  it('stripExtension remove só a última extensão', () => {
    expect(stripExtension('video.mp4')).toBe('video');
    expect(stripExtension('a.b.mkv')).toBe('a.b');
    expect(stripExtension('semext')).toBe('semext');
  });
});
