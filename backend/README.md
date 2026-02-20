# API Mapa de Contratos (Node.js + Express + SQLite)

## Requisitos
- Node.js 18+ (recomendado)

## Como rodar
```bash
npm install
npm start
```

A API sobe em: `http://localhost:3001`

### Endpoints
- `GET /health`
- `GET /api/contratos`
- `POST /api/contratos`
  - **Array**: substitui tudo (DELETE + INSERT) em transação
  - **Objeto**: cria 1 contrato
- `PUT /api/contratos/:id`

## Variáveis de ambiente (opcional)
Você pode criar um `.env` baseado no `.env.example`.

> **Observação:** este projeto não carrega `.env` automaticamente (para manter simples). 
> Se quiser, instale `dotenv` e faça `require('dotenv').config()` no topo do `server.js`.

## Exemplo de fetch no frontend
```js
const API_BASE = 'http://localhost:3001';

async function carregarContratosDaAPI() {
  const res = await fetch(`${API_BASE}/api/contratos`);
  if (!res.ok) throw new Error('Falha ao carregar contratos');
  return await res.json();
}

async function salvarTudoNaAPI(contratosArray) {
  const res = await fetch(`${API_BASE}/api/contratos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(contratosArray)
  });
  if (!res.ok) throw new Error('Falha ao salvar contratos');
  return await res.json();
}
```

## Banco de dados
O arquivo SQLite (`contratos.db`) será criado automaticamente na primeira execução.
O schema equivalente está em `init.sql`.
