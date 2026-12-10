import { afterEach, describe, expect, it, vi } from 'vitest';
import yaml from 'js-yaml';
import { ClashConfigBuilder } from '../src/builders/ClashConfigBuilder.js';
import { SingboxConfigBuilder } from '../src/builders/SingboxConfigBuilder.js';
import { SurgeConfigBuilder } from '../src/builders/SurgeConfigBuilder.js';
import { ProxyParser } from '../src/parsers/ProxyParser.js';
import { parseSocks } from '../src/parsers/protocols/socksParser.js';
import { convertYamlProxyToObject } from '../src/parsers/convertYamlProxyToObject.js';
import { convertSurgeProxyToObject } from '../src/parsers/convertSurgeProxyToObject.js';
import { encodeBase64 } from '../src/utils.js';

function mockFetchText(text) {
    vi.stubGlobal('fetch', vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => text,
        headers: {
            get: () => null
        }
    })));
}

describe('SOCKS5 and HTTP proxy protocol support', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    describe('parseSocks', () => {
        it('parses plain socks5:// links without credentials', () => {
            expect(parseSocks('socks5://198.51.100.10:7890#lab-socks5')).toEqual({
                tag: 'lab-socks5',
                type: 'socks',
                server: '198.51.100.10',
                server_port: 7890,
                version: '5'
            });
        });

        it('parses credentials, TLS, UDP, IPv6, and default port', () => {
            expect(parseSocks('socks5://u%401:p%3A2@[2409:8a71::1]:1081?udp=true&tls=1&sni=socks.example.com&insecure=1&fp=chrome#Socks%20TLS')).toEqual({
                tag: 'Socks TLS',
                type: 'socks',
                server: '2409:8a71::1',
                server_port: 1081,
                version: '5',
                username: 'u@1',
                password: 'p:2',
                udp: true,
                tls: {
                    enabled: true,
                    insecure: true,
                    server_name: 'socks.example.com',
                    utls: {
                        enabled: true,
                        fingerprint: 'chrome'
                    }
                }
            });

            expect(parseSocks('socks5h://proxy.example.com')).toEqual({
                tag: 'SOCKS5 proxy.example.com:1080',
                type: 'socks',
                server: 'proxy.example.com',
                server_port: 1080,
                version: '5'
            });
        });

        it('decodes Shadowrocket-style Base64 userinfo in socks:// links', () => {
            const token = encodeBase64('alice:s3cr:et');
            const parsed = parseSocks(`socks://${token}@10.0.0.2:1080#ShadowSocks5`);

            expect(parsed).toEqual({
                tag: 'ShadowSocks5',
                type: 'socks',
                server: '10.0.0.2',
                server_port: 1080,
                version: '5',
                username: 'alice',
                password: 's3cr:et'
            });
        });

        it('registers socks://, socks5://, and socks5h:// in ProxyParser', async () => {
            expect((await ProxyParser.parse('SOCKS5://10.0.0.1:7890#S5')).type).toBe('socks');
            expect((await ProxyParser.parse('socks://10.0.0.1:1080#S')).type).toBe('socks');
            expect((await ProxyParser.parse('socks5h://10.0.0.1:1080#S5H')).type).toBe('socks');
            expect(await ProxyParser.parse('socks5://:1080#BadHost')).toBeUndefined();
        });
    });

    describe('YAML and Surge input parsers', () => {
        it('parses Clash YAML socks5 and http proxies', () => {
            expect(convertYamlProxyToObject({
                name: 'Campus-S5',
                type: 'socks5',
                server: '198.51.100.10',
                port: 7890,
                username: 'u1',
                password: 'p1',
                udp: true
            })).toEqual({
                tag: 'Campus-S5',
                type: 'socks',
                server: '198.51.100.10',
                server_port: 7890,
                version: '5',
                username: 'u1',
                password: 'p1',
                udp: true
            });

            expect(convertYamlProxyToObject({
                name: 'Corp-HTTP',
                type: 'http',
                server: 'proxy.example.com',
                port: 8443,
                username: 'user',
                password: 'pass',
                tls: true,
                sni: 'proxy.example.com',
                'skip-cert-verify': true,
                headers: { 'X-Custom': 'yes' }
            })).toEqual({
                tag: 'Corp-HTTP',
                type: 'http',
                server: 'proxy.example.com',
                server_port: 8443,
                username: 'user',
                password: 'pass',
                headers: { 'X-Custom': 'yes' },
                tls: {
                    enabled: true,
                    server_name: 'proxy.example.com',
                    insecure: true
                }
            });
        });

        it('parses Surge socks5, socks5-tls, http, and https lines', () => {
            expect(convertSurgeProxyToObject('S5 = socks5, 198.51.100.10, 7890, alice, secret, udp-relay=true')).toEqual({
                tag: 'S5',
                type: 'socks',
                server: '198.51.100.10',
                server_port: 7890,
                version: '5',
                username: 'alice',
                password: 'secret',
                udp: true
            });

            expect(convertSurgeProxyToObject('HTTPS-Node = https, proxy.example.com, 443, username=u, password=p, sni=proxy.example.com, skip-cert-verify=true')).toEqual({
                tag: 'HTTPS-Node',
                type: 'http',
                server: 'proxy.example.com',
                server_port: 443,
                username: 'u',
                password: 'p',
                tls: {
                    enabled: true,
                    server_name: 'proxy.example.com',
                    insecure: true
                }
            });
        });
    });

    describe('Builder outputs', () => {
        const yamlInput = [
            'proxies:',
            '  - name: Campus-S5',
            '    type: socks5',
            '    server: 198.51.100.10',
            '    port: 7890',
            '    udp: true',
            '  - name: Secure-S5',
            '    type: socks5',
            '    server: socks.example.com',
            '    port: 1080',
            '    username: u1',
            '    password: p1',
            '    tls: true',
            '    skip-cert-verify: true',
            '  - name: Campus-HTTP',
            '    type: http',
            '    server: 198.51.100.10',
            '    port: 7890',
            '  - name: Secure-HTTP',
            '    type: http',
            '    server: http.example.com',
            '    port: 443',
            '    username: u2',
            '    password: p2',
            '    tls: true',
            '    sni: http.example.com',
            '    skip-cert-verify: true',
            '    headers:',
            '      X-Test: "1"'
        ].join('\n');

        it('emits valid Clash socks5 and http proxies from URI, Base64 remote sub, and YAML', async () => {
            mockFetchText(encodeBase64('socks5://198.51.100.10:7890#lab-socks5'));
            const remoteBuilder = new ClashConfigBuilder(
                'https://subscription.example.com/socks',
                'minimal',
                [],
                null,
                'zh-CN',
                'mihomo/1.0',
                false,
                false,
                undefined,
                undefined,
                true,
                {},
                true
            );
            const remoteConfig = yaml.load(await remoteBuilder.build());
            expect(remoteConfig.proxies).toEqual([
                {
                    name: 'lab-socks5',
                    type: 'socks5',
                    server: '198.51.100.10',
                    port: 7890,
                    udp: true
                }
            ]);

            const yamlBuilder = new ClashConfigBuilder(
                yamlInput,
                'minimal',
                [],
                null,
                'zh-CN',
                'mihomo/1.0',
                false,
                false,
                undefined,
                undefined,
                true,
                {},
                true
            );
            const yamlConfig = yaml.load(await yamlBuilder.build());
            const byName = Object.fromEntries(yamlConfig.proxies.map(p => [p.name, p]));

            expect(byName['Campus-S5']).toEqual({
                name: 'Campus-S5',
                type: 'socks5',
                server: '198.51.100.10',
                port: 7890,
                udp: true
            });
            expect(byName['Secure-S5']).toMatchObject({
                name: 'Secure-S5',
                type: 'socks5',
                username: 'u1',
                password: 'p1',
                tls: true,
                'skip-cert-verify': true,
                udp: true
            });
            expect(byName['Campus-HTTP']).toEqual({
                name: 'Campus-HTTP',
                type: 'http',
                server: '198.51.100.10',
                port: 7890
            });
            expect(byName['Campus-HTTP']).not.toHaveProperty('udp');
            expect(byName['Secure-HTTP']).toMatchObject({
                name: 'Secure-HTTP',
                type: 'http',
                username: 'u2',
                password: 'p2',
                tls: true,
                sni: 'http.example.com',
                'skip-cert-verify': true,
                headers: { 'X-Test': '1' }
            });
        });

        it('emits sing-box socks and http outbounds and drops TLS-wrapped socks', async () => {
            const builder = new SingboxConfigBuilder(yamlInput, 'minimal', [], null, 'zh-CN', 'sing-box/1.12');
            const config = await builder.build();
            const byTag = Object.fromEntries(config.outbounds.filter(o => o.server).map(o => [o.tag, o]));

            expect(byTag['Campus-S5']).toEqual({
                tag: 'Campus-S5',
                type: 'socks',
                server: '198.51.100.10',
                server_port: 7890,
                version: '5'
            });
            expect(byTag['Secure-S5']).toBeUndefined();
            expect(byTag['Campus-HTTP']).toEqual({
                tag: 'Campus-HTTP',
                type: 'http',
                server: '198.51.100.10',
                server_port: 7890
            });
            expect(byTag['Secure-HTTP']).toMatchObject({
                tag: 'Secure-HTTP',
                type: 'http',
                server: 'http.example.com',
                server_port: 443,
                username: 'u2',
                password: 'p2',
                headers: { 'X-Test': '1' },
                tls: {
                    enabled: true,
                    server_name: 'http.example.com',
                    insecure: true
                }
            });
        });

        it('emits Surge socks5, socks5-tls, http, and https lines', async () => {
            const builder = new SurgeConfigBuilder(yamlInput, 'minimal', [], null, 'zh-CN', null, false);
            const output = await builder.build();

            expect(output).toContain('Campus-S5 = socks5, 198.51.100.10, 7890, udp-relay=true');
            expect(output).toContain('Secure-S5 = socks5-tls, socks.example.com, 1080, username=u1, password=p1, skip-cert-verify=true');
            expect(output).toContain('Campus-HTTP = http, 198.51.100.10, 7890');
            expect(output).toContain('Secure-HTTP = https, http.example.com, 443, username=u2, password=p2, sni=http.example.com, skip-cert-verify=true');
        });
    });
});
