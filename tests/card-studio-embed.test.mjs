import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { embedStudioHtml } from '../framework/card-studio-embed.mjs';

test('embedded studio scopes APIs and removes the private child token without altering content', () => {
  const html = '<html><head><style>@font-face{src:url(\'/api/ui-font/regular\')}</style></head><body><script>var API_TOKEN = "private-child-token";var content="原始中文正文";</script></body></html>';
  const embedded = embedStudioHtml(html);
  assert.ok(!embedded.includes('private-child-token'));
  assert.ok(embedded.includes('/card-studio/api/ui-font/regular'));
  assert.ok(embedded.includes('原始中文正文'));
  assert.ok(embedded.includes('__workbenchOpenCard'));
  for (const match of embedded.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) new vm.Script(match[1]);
});

test('Windows CRLF 模块生成的内嵌脚本按浏览器换行规范化，CSP 哈希不随检出方式变化', () => {
  const html='<html>\r\n<head></head>\r\n<body><script>var content="中文正文";\r\n</script></body></html>';
  const embedded=embedStudioHtml(html);
  assert.equal(embedded.includes('\r'),false);
  assert.ok(embedded.includes('中文正文'));
  for(const match of embedded.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
});
