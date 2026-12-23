import test from 'node:test';
import assert from 'node:assert/strict';
import { authErrorMessage } from '../lib/auth/errors.ts';

test('traduz Invalid origin sem vazar inglês', () => {
  assert.equal(
    authErrorMessage({ code: 'INVALID_ORIGIN', message: 'Invalid origin' }, 'fallback'),
    'Este endereço ainda não está autorizado para entrar. Avise o responsável pelo sistema.',
  );
});

test('traduz credenciais, conta existente, OTP e rate limit', () => {
  assert.equal(authErrorMessage({ message: 'Invalid email or password' }, 'x'), 'E-mail ou senha inválidos.');
  assert.match(authErrorMessage({ message: 'User already exists' }, 'x'), /Já existe uma conta/);
  assert.match(authErrorMessage({ message: 'Invalid OTP' }, 'x'), /Código inválido/);
  assert.match(authErrorMessage({ status: 429, message: 'Too many requests' }, 'x'), /Muitas tentativas/);
});

test('erro desconhecido usa fallback em português', () => {
  assert.equal(authErrorMessage({ message: 'Something unexpected' }, 'Não foi possível concluir.'), 'Não foi possível concluir.');
});
