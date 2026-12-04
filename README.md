# VFC Multimarcas — Sistema de vendas

Aplicação web em evolução para gestão de veículos, clientes, propostas,
contratos, equipes e relatórios.

## Arquitetura

- **Frontend:** React 19, TypeScript, Vite 8 e Tailwind CSS v4 na raiz.
- **API:** Node.js, Express e ES Modules em `backend/`.
- **Banco:** MySQL 8+ com Prisma; migrações em
  `backend/prisma/migrations/`.
- **Uploads:** imagens e vídeos de veículos ficam em `VEHICLE_UPLOAD_DIR`
  (padrão `/home/u366207451/my-imagens`; em desenvolvimento, se esse
  diretório não for gravável, usa `backend/uploads/vehicles`) e são
  servidos pela API em `/uploads/vehicles`. Mídias antigas em
  `backend/uploads/` continuam sendo servidas.
- **FIPE:** o cadastro segue o fluxo Tipo (carro, moto, caminhão) → Marca → Modelo → Ano
  e retorna mês de referência, valor FIPE, código FIPE, combustível e ano modelo,
  vindos da API v2 (`https://fipe.parallelum.com.br/api/v2`) via proxy autenticado em
  `/api/veiculos/fipe/...?type=cars|motorcycles|trucks`, com cache em memória. Opcional:
  `FIPE_API_TOKEN` (a cota anônima é pequena).

A implementação ainda não atende a todos os critérios da especificação
mestre e não deve ser considerada pronta para produção. Consulte o
[manual local e de publicação na Hostinger](./MANUAL_SUBIDA_HOSTINGER.md)
para lacunas, bloqueadores, configuração e procedimentos de subida.

O módulo **Classificados** consulta os veículos cadastrados pela API,
exibe seus dados e mídias e permite iniciar uma simulação já vinculada ao
veículo selecionado.

## Requisitos

- Node.js 22 (versão declarada em `.mise.toml`) e npm.
- MySQL 8 ou superior.
- Git e acesso à rede para instalar dependências.

## Configuração local

1. Configure MySQL e crie `backend/.env` com `DATABASE_URL` e
   `JWT_SECRET`. O manual explica as variáveis necessárias e como criar o
   banco.
2. Instale as dependências da API e do frontend:

   ```bash
   cd backend
   npm ci
   cd ..
   npm ci
   ```

3. Na raiz do repositório, inicie frontend e API juntos:

   ```bash
   npm run dev
   ```

   O comando gera o cliente Prisma, aplica as migrações pendentes e só então inicia
   a API com recarregamento automático e o Vite. Para depurar os processos
   separadamente, use `npm run dev:backend` e `npm run dev:frontend`.

   Em produção, `cd backend && npm start` também gera o cliente Prisma e executa
   `prisma migrate deploy` antes de iniciar a API. Use `npm run start:only` para
   iniciar sem gerar o cliente ou aplicar migrações.

O backend usa a porta `4000` e o Vite usa `8443` por padrão. No
desenvolvimento, o Vite encaminha `/api` e `/uploads` para o backend.
No primeiro acesso, a aplicação solicita a configuração do administrador
inicial usando `INITIAL_ADMIN_SETUP_TOKEN` configurado somente no ambiente
da API. O procedimento e os demais bloqueadores de publicação estão no
manual; teste o fluxo em banco local/homologação antes de publicar.

## Testes manuais da API com Thunder Client

Importe a coleção `backend/thunder-client/VFC-Multimarcas.json` na
extensão Thunder Client. Configure as variáveis `baseUrl` (por exemplo
`http://localhost:4000`), `token` e `role`. Execute
`POST /api/auth/login` sem autorização, copie `data.token` da resposta e
defina-o em `token` no ambiente Thunder Client. As demais chamadas
protegidas usam Bearer Token.

A coleção cobre os endpoints atualmente montados no Express. Campos de
ID são variáveis (`{{resourceId}}`, `{{clienteId}}`, `{{veiculoId}}`,
etc.) e precisam ser substituídos por registros de teste existentes.
Criações e alterações devem ser testadas somente em banco local ou de
homologação. `POST /api/auth/register` permanece na coleção apenas para
confirmar que responde `410` e não cria usuários. Use as requisições de
estado e criação do administrador inicial somente durante o bootstrap.

Os endpoints ausentes exigidos pela especificação não aparecem como
implementados na coleção. O inventário de lacunas está no manual.

## Build e testes

```bash
# Frontend (na raiz)
npm run build

# Testes existentes do backend
cd backend
npm test
```

## Publicação

O procedimento documentado considera uma VPS Hostinger Ubuntu com Nginx
e API Node.js persistente. Confirme os recursos do plano contratado e
siga o [manual de publicação](./MANUAL_SUBIDA_HOSTINGER.md). Não use as
credenciais de desenvolvimento do Docker Compose em produção.

## Repositório

<https://github.com/herliton/proposta-sistema-de-vendas>
