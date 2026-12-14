# Aprovação de Conteúdo

Aplicação React + TypeScript para planejar conteúdos, acompanhar revisões e aprovações. O Supabase mantém os dados sincronizados entre os editores.

## Requisitos

- Node.js 20+
- Um projeto Supabase

## Supabase

1. Execute [`SUPABASE_SETUP.sql`](./SUPABASE_SETUP.sql) no SQL Editor do projeto.
2. Em **Authentication → Providers → Email**, habilite o cadastro por e-mail e mantenha a confirmação de e-mail ativa.
3. Crie uma conta para `gomesheitorvp@gmail.com` pela página inicial e confirme o endereço. O SQL configura essa conta como administradora geral e programadora, automaticamente. Se ela já existir e estiver confirmada, a configuração também é aplicada ao executar o SQL.
4. Em **Authentication → URL Configuration**, configure a URL publicada (incluindo o caminho do GitHub Pages, se houver) como Site URL e Redirect URL. Adicione também a URL de confirmação usada pelo cadastro, com `?auth=confirmed` ao final; por exemplo, `https://seu-site.com/?auth=confirmed` ou `https://seu-usuario.github.io/marketing-content-dashboard/?auth=confirmed`. Para desenvolvimento, adicione também `http://localhost:5173/aprovacao-conteudo/?auth=confirmed`.
5. Os usuários podem criar a própria conta na tela de login. Depois de confirmar o e-mail e entrar, recebem automaticamente um espaço de trabalho pessoal com perfil de administrador. Participar de outras empresas é opcional e não é necessário para começar a usar o painel.

Se o cadastro mostrar `email rate limit exceeded`, a cota de e-mails foi atingida. Ela é diferente do limite de requisições de cadastro/login: a cota de e-mails é compartilhada pelo projeto e inclui confirmações e outros e-mails de autenticação enviados, inclusive reenvios e recuperações de senha. O SMTP padrão do Supabase permite somente 2 e-mails por hora. Para usar a cota configurada em **Authentication → Rate Limits → Emails sent**, é necessário ter um SMTP personalizado ativo ou um Send Email Hook; confira também a cota do próprio provedor. Configure o SMTP em [Authentication → SMTP](https://supabase.com/dashboard/project/rinsachmljzzzvcgqowi/auth/smtp) e revise os limites em [Authentication → Rate Limits](https://supabase.com/dashboard/project/rinsachmljzzzvcgqowi/auth/rate-limits). Não existe envio literalmente ilimitado.

O SQL migra as publicações atuais para a empresa principal **Space Social** (`your-space`) e preserva as publicações já vinculadas a outras empresas. Também cria um espaço pessoal, com acesso de administrador, para cada conta confirmada existente e prepara a criação automática para novas contas após a confirmação do e-mail. A conta `gomesheitorvp@gmail.com` permanece como administradora geral e administradora da empresa Space Social. Se ela já existir e estiver confirmada, a configuração é aplicada ao executar o SQL.

Na aplicação, use o seletor no topo para alternar entre empresas ou **+ Nova empresa** para criar uma. O menu **Perfil** reúne a navegação para o painel, as configurações do perfil e a criação de empresas. Em **Gerenciar empresa**, administradores podem administrar a equipe, renomear ou arquivar a empresa; arquivar preserva conteúdos e equipe, e a restauração fica disponível na lista de empresas arquivadas. Também é possível excluir permanentemente uma empresa arquivada; a confirmação informa que essa ação apaga todos os conteúdos e membros e não pode ser desfeita. A empresa principal Space Social não pode ser arquivada nem excluída. Administradores também podem adicionar contas com e-mail confirmado e definir o perfil **Administrador**, **Programador** ou **Revisor** naquela empresa; remover alguém de uma equipe não altera o acesso dessa pessoa às outras empresas. O administrador geral pode visualizar e gerenciar as equipes de todas as empresas, mas espaços pessoais aparecem apenas para seus proprietários.

O botão de tema no cabeçalho oferece **Claro**, **Escuro** e **Sistema**. O modo **Claro** é o padrão na primeira visita; **Sistema**, quando selecionado, acompanha a preferência do navegador. O botão mostra o sol no modo claro e a lua no modo escuro. A escolha fica salva no próprio navegador e é aplicada antes da interface aparecer. O botão também está disponível nas telas de acesso, equipe, administração e perfil.

Em **Perfil → Configuração**, cada usuário pode atualizar o nome e a foto exibidos para sua equipe. Em **Gerenciar empresa → Configuração**, administradores também podem definir ou remover a foto da empresa ou do espaço pessoal; ela aparece no seletor de empresas, com iniciais como fallback. O e-mail da conta é mostrado como somente leitura. Para habilitar o envio e a exibição das fotos, execute novamente o arquivo completo `SUPABASE_SETUP.sql`; ele cria buckets públicos para os avatares, limita os arquivos a 5 MB, permite que cada usuário altere somente a própria foto de perfil e restringe fotos de empresa aos administradores daquele espaço e aos administradores gerais. Se o Supabase bloquear o envio por RLS, execute novamente essa versão atualizada do SQL no SQL Editor.

Para reduzir o tempo de carregamento, fotos de perfil e empresa são redimensionadas e convertidas para WebP antes do envio; GIFs mantêm a animação. O calendário carrega as capas apenas para o mês exibido, e as imagens abaixo da área visível são carregadas sob demanda. O `SUPABASE_SETUP.sql` cria um índice de empresa/data para acelerar essa consulta.

Na mesma tela, **Deletar conta** abre uma confirmação antes da exclusão permanente. A conta, o espaço pessoal e seus conteúdos são excluídos; a participação nas demais empresas é removida, mas os espaços e conteúdos delas são preservados. Se a conta possuir outra empresa, a propriedade é transferida para um administrador existente. Para uma empresa sem outro administrador, é necessário promover alguém antes de excluir a conta. A função protegida exige a sessão autenticada e é instalada pelo `SUPABASE_SETUP.sql`.

Execute o arquivo completo [`SUPABASE_SETUP.sql`](./SUPABASE_SETUP.sql) no SQL Editor do Supabase para instalar as funções, as políticas RLS e o isolamento de publicações por empresa. Execute-o novamente para aplicar a criação automática dos espaços pessoais e migrar contas confirmadas existentes; a operação preserva os registros existentes. O espaço pessoal não pode ser arquivado nem excluído. O arquivamento de outras empresas mantém os conteúdos e membros vinculados, e a restauração devolve o acesso. A exclusão permanente fica restrita a empresas arquivadas e administradores e remove em cascata seus conteúdos e membros.

Ao confirmar o e-mail, a pessoa volta para a tela de login e entra com a senha cadastrada. O perfil escolhido pelo administrador continua salvo no Supabase e é aplicado quando ela entrar; confirme que a função `list_panel_accounts` e as tabelas estão configuradas executando o SQL acima. O link **Esqueci minha senha** envia uma mensagem de recuperação para o e-mail informado. Configure a URL local e publicada como Redirect URL do Supabase para que o link retorne ao app.

O cliente usa uma chave **publishable** no navegador. Ela é pública por definição; nunca coloque chaves `secret` ou `service_role` no código. O RLS isola as publicações e equipes por empresa: programadores editam, revisores leem conteúdos em revisão, aprovados e devolvidos para ajustes, e administradores gerenciam os perfis locais por funções protegidas do banco.

O painel do revisor mostra publicações em revisão, aprovadas e devolvidas para ajustes nas visualizações Cards, Calendário e Tabela; rascunhos continuam restritos aos programadores. Para habilitar a leitura dos pareceres já registrados, execute novamente o arquivo completo [`SUPABASE_SETUP.sql`](./SUPABASE_SETUP.sql) no SQL Editor.

Administradores podem abrir uma publicação e usar **Resetar observações** para apagar todos os pareceres dos revisores daquele conteúdo. O status, o histórico e as observações de produção são preservados. A função protegida do banco exige que um administrador esteja autenticado; execute novamente o `SUPABASE_SETUP.sql` no SQL Editor para habilitá-la.

### Imagens e segurança

As imagens dos conteúdos ficam no bucket **privado** `post-images`, e a tabela `posts` guarda só o caminho de cada arquivo. Assim, carregar o mês não baixa mais as imagens dentro do JSON. O painel mostra as imagens por links assinados que expiram em uma hora, e só membros da empresa conseguem gerá-los. Revisores só veem imagens de conteúdos em revisão, em ajustes ou aprovados. Conteúdos antigos, com imagens dentro do JSON, continuam funcionando e são movidos para o bucket em segundo plano quando um administrador ou programador abre o mês.

Para ativar, execute [`SUPABASE_SECURITY_UPDATE.sql`](./SUPABASE_SECURITY_UPDATE.sql) no SQL Editor. O mesmo conteúdo já faz parte do `SUPABASE_SETUP.sql`. Esse SQL também:

- impede a listagem pública dos buckets de fotos (as fotos continuam abrindo pelo link);
- impede que pareceres de revisão sejam gravados fora das funções de revisão;
- tira dos visitantes sem login qualquer acesso às tabelas e funções do app.

Enquanto o SQL não for executado, o painel continua salvando as imagens dentro do conteúdo, como antes.

No navegador, o `index.html` define uma Content Security Policy que só permite scripts do próprio site e conexões com o Supabase do projeto. O app se recusa a abrir dentro de um iframe, e links de conteúdo só são exibidos se forem `http` ou `https`.

## Agendar posts e Instagram

**Agendar posts** (botão ao lado de **Planejamento**, no topo) lista todos os conteúdos **aprovados** do planejamento, de hoje em diante, agrupados por dia. O dia já vem do planejamento e você escolhe a hora (com sugestões dos melhores horários do perfil); a hora fica salva no próprio conteúdo (`scheduledTime`). A aba **Resultados** mostra os insights do Instagram em linguagem simples (alcance diário, novos seguidores, melhores horários, desempenho por formato, público por idade/gênero/cidade e todas as publicações) e atualiza sozinha a cada 30 minutos. O botão **Publicar**, ao lado de **Programar**, publica na hora no Instagram conectado: as imagens do conteúdo viram JPG (formato exigido pelo Instagram, cortadas entre 4:5 e 1,91:1), uma imagem vira foto e 2 a 10 viram carrossel, com a legenda do conteúdo. Para isso o login da Meta precisa incluir a permissão de publicação (instagram_content_publish no login unificado). **Nova empresa** fica no menu do perfil, acima de **Gerenciar empresa**. No modo demonstração (`?demo=1`) tudo usa dados de exemplo.

### Regra das conexões (por empresa)

- Cada empresa (workspace) tem as **próprias** redes sociais conectadas. Ao trocar de empresa no seletor do topo, as conexões trocam junto.
- A conexão é da empresa, não de uma ferramenta: o Instagram conectado vale para **todas** as ferramentas dela (Agendar posts, resultados e, depois, publicação direta).
- Uma mesma conta do Instagram só pode estar conectada a **uma** empresa (índice único em `instagram_accounts.ig_user_id`; o retorno do login recusa a conta se ela já estiver em outra empresa).
- As conexões ficam em **Perfil → Gerenciar empresa → Conexões** (`?connections=1`), ao lado de "Equipe e configuração". Lá estão o Instagram, as próximas redes (Facebook, TikTok, LinkedIn) e os CRMs, cada um com o ícone oficial da marca. No código, todas as ferramentas usam o hook `useWorkspaceInstagram` (`src/features/connections/`), chamado uma vez no `App`.

A conexão usa a **API do Instagram** da Meta e funciona com contas profissionais (Empresa ou Criador de conteúdo).

**No servidor (já criado no projeto Supabase):**

- [`SUPABASE_INSTAGRAM.sql`](./SUPABASE_INSTAGRAM.sql): `instagram_accounts` (dados públicos da conta, leitura pelos membros da empresa), `instagram_tokens`, `instagram_oauth_states` e `instagram_cache` (só as Edge Functions acessam).
- Edge Functions em [`supabase/functions`](./supabase/functions): `instagram` (iniciar conexão, desconectar e ler posts, insights e melhores horários) e `instagram-callback` (retorno do login do Instagram). O token fica só no servidor e é renovado automaticamente antes de vencer (60 dias).

**Para ativar a conexão (apps novos da Meta, "login unificado"):**

Desde o fim de 2026, apps novos da Meta não têm mais a "Configuração da API com login do Instagram" (nem ID/chave do Instagram separados). O Instagram é conectado pelo **Login do Facebook para Empresas** com uma configuração, e os dados vêm de `graph.facebook.com`. O código usa esse modo automaticamente quando os três segredos abaixo existem.

1. No app da Meta (tipo **Empresa**, ligado a um portfólio empresarial), em **Casos de uso → API do Instagram → Personalizar**, cadastre a URL de redirecionamento `https://rinsachmljzzzvcgqowi.supabase.co/functions/v1/instagram-callback` e crie uma **configuração** (Login do Facebook para Empresas) com o ativo **Conta do Instagram** e as permissões `instagram_basic`, `instagram_manage_comments` e `instagram_content_publish`.
2. Em [Supabase → Edge Functions → Secrets](https://supabase.com/dashboard/project/rinsachmljzzzvcgqowi/functions/secrets), cadastre `FACEBOOK_APP_ID` e `FACEBOOK_APP_SECRET` (Configurações do app → Básico) e `INSTAGRAM_LOGIN_CONFIG_ID` (ID da configuração). Nunca coloque a chave secreta no código.
3. Em **Configurações do app → Básico**, preencha as URLs de Política de Privacidade, Termos e Exclusão de dados (seção abaixo).
4. Em modo de desenvolvimento, só pessoas com função no app conseguem conectar. Para clientes, envie o app para a **Análise do app** e conclua a verificação da empresa.

Se a conexão falhar, os logs da função `instagram-callback` mostram a linha `instagram-callback unified discovery` com o que a Meta devolveu.

**Apps antigos (login do Instagram):** sem os segredos acima, o código usa a Configuração da API com login do Instagram, com `INSTAGRAM_APP_ID` e `INSTAGRAM_APP_SECRET` e os escopos `instagram_business_basic`, `instagram_business_manage_insights` e `instagram_business_content_publish`.

Depois disso, em **Agendar posts → Conexões**, administradores e programadores da empresa clicam em **Conectar com o Instagram**. O melhor horário vem dos seguidores online por hora (contas com 100+ seguidores) ou, na falta dele, do engajamento dos próprios posts. A publicação automática no horário programado é a próxima etapa.

## Facebook (Página da empresa)

Cada empresa liga **uma** Página do Facebook em **Gerenciar empresa → Conexões**. Uma mesma Página só pode estar em uma empresa. Se a pessoa administra várias Páginas, escolhe qual é a da empresa logo depois do login.

**No servidor (já criado no projeto Supabase):**

- [`SUPABASE_FACEBOOK.sql`](./SUPABASE_FACEBOOK.sql): `facebook_pages` (dados públicos da Página, leitura pelos membros da empresa), `facebook_tokens`, `facebook_oauth_states`, `facebook_page_choices` e `meta_data_deletions` (só as Edge Functions acessam).
- Edge Functions: `facebook` (iniciar, escolher a Página, atualizar, desconectar) e `facebook-callback` (retorno do login do Facebook).

**Para ativar** (no mesmo app da Meta do Instagram):

1. Adicione o produto **Login do Facebook para Empresas** e cadastre a URL de redirecionamento `https://rinsachmljzzzvcgqowi.supabase.co/functions/v1/facebook-callback`.
2. Crie uma **Configuração** com as permissões `pages_show_list`, `pages_read_engagement`, `read_insights`, `pages_manage_posts` e `business_management`, e copie o ID da configuração.
3. Em [Supabase → Edge Functions → Secrets](https://supabase.com/dashboard/project/rinsachmljzzzvcgqowi/functions/secrets), cadastre `FACEBOOK_APP_ID` e `FACEBOOK_APP_SECRET` (Configurações do app → Básico) e `FACEBOOK_LOGIN_CONFIG_ID` (ID da configuração). Sem `FACEBOOK_LOGIN_CONFIG_ID`, o login pede as permissões pelo parâmetro `scope`.

## Privacidade e exclusão de dados (exigências da Meta)

- Política de Privacidade: `https://spacesocial.com.br/privacidade/`
- Condições gerais de utilização: `https://spacesocial.com.br/termos/`
- Política de Cookies: `https://spacesocial.com.br/cookies/`
- No cadastro, a pessoa marca "Li e aceito a Política de privacidade, Condições gerais de utilização e Política de Cookies"; o aceite fica em `user_metadata.terms_accepted_at` e `terms_version`.
- Instruções de exclusão de dados: `https://spacesocial.com.br/exclusao-de-dados/`
- Callback de exclusão de dados: `https://rinsachmljzzzvcgqowi.supabase.co/functions/v1/meta-data-deletion?tipo=exclusao`
- Callback de cancelamento da autorização: `https://rinsachmljzzzvcgqowi.supabase.co/functions/v1/meta-data-deletion?tipo=desautorizar`

A Edge Function `meta-data-deletion` confere o `signed_request` com o segredo do Instagram ou do Facebook, apaga as conexões daquela pessoa (com os tokens) e, no pedido de exclusão, devolve o código de confirmação que aparece na página de exclusão de dados.

## Desenvolvimento local

```sh
npm install
npm start
```

## Importar planilha

Exporte a aba do Google Sheets como CSV. No painel, clique em **Importar CSV** e escolha o arquivo. São aceitos CSVs com colunas de título/data e o modelo de planejamento com linhas `Tema`, `Data` e `Dia`. No modelo de campanha, o ano é inferido pelos dias da semana; confirme as datas na visualização antes de usar os registros.

No modo de demonstração (`?demo=1`), as alterações existem apenas na sessão do navegador. Use `?demo=1&role=revisor` para visualizar a tela de revisão e `?demo=1&role=admin&admin=1` para experimentar a administração. Na versão normal, os registros são gravados no Supabase e exigem uma conta com acesso à empresa selecionada.

Para verificar os temas localmente, abra `http://localhost:5173/aprovacao-conteudo/?demo=1` e alterne entre **Claro**, **Escuro** e **Sistema**. Repita nas visualizações Cards, Calendário e Tabela, no formulário de novo conteúdo e nas telas `?demo=1&role=admin&profile=1`, `?demo=1&role=admin&team=1` e `?demo=1&admin=1`. Recarregue em cada opção para confirmar a persistência; em **Sistema**, altere a preferência de aparência do navegador e confirme que uma escolha manual de **Claro** continua clara.

## Deploy

O workflow [deploy.yml](./.github/workflows/deploy.yml) compila a aplicação React e publica `dist` no GitHub Pages a cada push para `main`. Em **Settings → Pages**, selecione **GitHub Actions** como origem do deploy.
