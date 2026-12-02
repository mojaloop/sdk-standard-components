/*****
 License
 --------------
 Copyright © 2020-2025 Mojaloop Foundation
 The Mojaloop files are made available by the Mojaloop Foundation under the Apache License, Version 2.0 (the "License") and you may not use these files except in compliance with the License. You may obtain a copy of the License at

 http://www.apache.org/licenses/LICENSE-2.0

 Unless required by applicable law or agreed to in writing, the Mojaloop files are distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the specific language governing permissions and limitations under the License.

 Contributors
 --------------
 This is the official list of the Mojaloop project contributors for this file.
 Names of the original copyright holders (individuals or organizations)
 should be listed with a '*' in the first column. People who have
 contributed from an organization can be listed under the organization
 that actually holds the copyright for their contributions (see the
 Mojaloop Foundation for an example). Those individuals should have
 their names indented and be marked with a '-'. Email address can be added
 optionally within square brackets <email>.

 * Mojaloop Foundation
 - Name Surname <name.surname@mojaloop.io>

 --------------
 ******/

'use strict';

const fs = require('fs');
const jws = require('jws');
const base64url = require('base64url');
const safeStringify = require('safe-stable-stringify');
const JwsTest = require('../../src/lib/jws');
const Validator = JwsTest.validator;
const Signer = JwsTest.signer;
const mockLogger = require('../__mocks__/mockLogger');

const signingKey = fs.readFileSync(__dirname + '/data/jwsSigningKey.pem');
const validationKey = fs.readFileSync(__dirname + '/data/jwsValidationKey.pem');

// These tests lock in that the validator refuses the classic JWS downgrade and
// algorithm confusion attacks. The signer only ever produces RS256 or ES256 and
// the validator pins the permitted algorithms, so none of these crafted tokens
// should ever validate. The tests fail if a future change relaxes that.
describe('JWS validator rejects downgrade and algorithm confusion attacks', () => {
    const date = new Date().toISOString();
    const body = { test: 123 };
    const uri = 'https://someswitch.com:443/prefix/parties/MSISDN/12345678';
    const fspiopUri = '/parties/MSISDN/12345678';

    const protectedFields = {
        'FSPIOP-URI': fspiopUri,
        'FSPIOP-HTTP-Method': 'PUT',
        'FSPIOP-Source': 'mojaloop-sdk',
        'FSPIOP-Destination': 'some-other-fsp',
        'Date': date
    };

    const requestHeaders = () => ({
        'fspiop-source': 'mojaloop-sdk',
        'fspiop-destination': 'some-other-fsp',
        'date': date,
        'fspiop-http-method': 'PUT',
        'fspiop-uri': fspiopUri
    });

    const makeValidator = () => new Validator({
        validationKeys: { 'mojaloop-sdk': validationKey },
        logger: mockLogger({ app: 'jws-security-test' }, undefined)
    });

    const validateWith = (signatureHeader) => {
        const request = {
            headers: { ...requestHeaders(), 'fspiop-signature': signatureHeader },
            body
        };
        makeValidator().validate(request);
    };

    test('Should reject a token that claims the none algorithm', () => {
        const protectedHeader = base64url(JSON.stringify({ alg: 'none', ...protectedFields }));
        const signatureHeader = JSON.stringify({ protectedHeader, signature: '' });
        expect(() => validateWith(signatureHeader)).toThrow();
    });

    test('Should reject an HMAC token signed with the RSA public key as the secret', () => {
        const token = jws.sign({
            header: { alg: 'HS256', ...protectedFields },
            payload: safeStringify(body),
            secret: validationKey.toString(),
            encoding: 'utf8'
        });
        const [protectedHeader, , signature] = token.split('.');
        const signatureHeader = JSON.stringify({ protectedHeader, signature });
        expect(() => validateWith(signatureHeader)).toThrow();
    });

    test('Should reject an RSA signature that uses an algorithm outside the permitted set', () => {
        const token = jws.sign({
            header: { alg: 'RS512', ...protectedFields },
            payload: safeStringify(body),
            secret: signingKey.toString(),
            encoding: 'utf8'
        });
        const [protectedHeader, , signature] = token.split('.');
        const signatureHeader = JSON.stringify({ protectedHeader, signature });
        expect(() => validateWith(signatureHeader)).toThrow();
    });

    test('Should accept a correctly signed request so the rejection tests are meaningful', () => {
        const signer = new Signer({
            signingKey,
            logger: mockLogger({ app: 'jws-security-test' }, undefined)
        });
        const opts = {
            headers: {
                'fspiop-source': 'mojaloop-sdk',
                'fspiop-destination': 'some-other-fsp',
                'date': date
            },
            method: 'PUT',
            uri,
            body: { ...body }
        };
        signer.sign(opts);
        expect(() => {
            makeValidator().validate({ headers: opts.headers, body });
        }).not.toThrow();
    });
});
