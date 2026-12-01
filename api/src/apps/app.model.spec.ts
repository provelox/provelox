import { envVar } from './app.model';

const accepts = (key: string) => envVar.safeParse({ key, value: '' }).success;

describe('envVar key', () => {
  it('accepts the dotted names services configure themselves with', () => {
    for (const key of [
      'cluster.name',
      'xpack.security.enabled',
      'node.name',
      'ES_JAVA_OPTS',
      '_private',
    ])
      expect(accepts(key)).toBe(true);
  });

  it('still refuses what is not a name', () => {
    for (const key of [
      '',
      '1A',
      '.leading',
      'trailing.',
      'a b',
      'a=b',
      'a-b',
      'a/b',
      'a..b',
    ])
      expect(accepts(key)).toBe(false);
  });
});
