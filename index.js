require('dotenv').config();
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  Browsers,
  delay
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const qrcode = require('qrcode-terminal');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const cron = require('node-cron');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// ============================================================================
// 1. CATÁLOGO EXCLUSIVO DE BOOKS EM PDF (COM EXCEÇÃO DAS FOTOS DO ORO)
// ============================================================================
const FOTOS_ORO = [
  { tipo: 'image', caminho: './midias/ilha-pura/oro1.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro2.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro3.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro4.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro5.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro6.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro7.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro8.jpg' },
  { tipo: 'image', caminho: './midias/ilha-pura/oro9.jpg' }
];

const CATALOGO_BOOKS = {
  oro: {
    nome: 'Oro (Ilha Pura - Barra Olímpica)',
    isIlhaPura: true,
    arquivos: FOTOS_ORO
  },
  elos: {
    nome: 'Elos (Ilha Pura - Barra Olímpica)',
    isIlhaPura: true,
    arquivos: [
      { tipo: 'document', caminho: './midias/ilha-pura/elos.pdf', nomeArquivo: 'Apresentacao_Elos_Ilha_Pura.pdf' }
    ]
  },
  pura: {
    nome: 'Pura (Ilha Pura - Barra Olímpica)',
    isIlhaPura: true,
    arquivos: [
      { tipo: 'document', caminho: './midias/ilha-pura/pura.pdf', nomeArquivo: 'Apresentacao_Pura_Ilha_Pura.pdf' }
    ]
  },
  astra: {
    nome: 'Astra (Ilha Pura - Barra Olímpica)',
    isIlhaPura: true,
    arquivos: [
      { tipo: 'document', caminho: './midias/ilha-pura/Astra.pdf', nomeArquivo: 'Apresentacao_Astra_Ilha_Pura.pdf' }
    ]
  },
  'ilha-pura': {
    nome: 'Ilha Pura (Pura e Oro)',
    isIlhaPura: true,
    arquivos: [
      { tipo: 'document', caminho: './midias/ilha-pura/pura.pdf', nomeArquivo: 'Apresentacao_Pura_Ilha_Pura.pdf' },
      ...FOTOS_ORO
    ]
  },
  veredas: {
    nome: 'Park Veredas (Campo Grande)',
    isIlhaPura: false,
    arquivos: [
      { tipo: 'document', caminho: './midias/veredas/9218.8_PRESENTATION PARK VEREDAS_800x1280px.pdf', nomeArquivo: 'Apresentacao_Park_Veredas.pdf' }
    ]
  },
  'zona-norte': {
    nome: 'Residencial Nova Olaria (Zona Norte)',
    isIlhaPura: false,
    arquivos: [
      { tipo: 'document', caminho: './midias/zona-norte/nova-olaria.pdf', nomeArquivo: 'Apresentacao_Residencial_Nova_Olaria.pdf' }
    ]
  }
};

// ============================================================================
// 2. DOCUMENTAÇÃO ENXUTA COM AVISO DE RETORNO DA ADRIANA
// ============================================================================
const DOCS_RENDA_FORMAL = `✅ *Documentos (Renda Formal):*
• RG e CPF
• Certidão de nascimento ou casamento
• Comprovante de residência
• 3 últimos contracheques
• CTPS digital
• Extrato FGTS atual
• Declaração de IR completa com recibo
• E-mail

Pode enviar aqui mesmo fotos ou PDFs. Assim que você enviar, a *Adriana* entrará em contato para dar andamento!`;

const DOCS_RENDA_INFORMAL = `✅ *Documentos (Renda Informal / Autônomo):*
• RG e CPF
• Certidão de nascimento ou casamento
• Comprovante de residência
• CTPS digital
• Imposto de renda (se declarar)
• E-mail
• 12 últimos meses de extratos bancários em PDF (⚠️ não pode ser print)

Pode enviar aqui mesmo fotos ou PDFs. Assim que você enviar, a *Adriana* entrará em contato para dar andamento!`;

// ============================================================================
// 3. UTILITÁRIOS: HORÁRIO, GATILHO DE LEAD E BUFFER ANTI-DUPLICIDADE
// ============================================================================
function obterSaudacaoHorario() {
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const hora = agora.getHours();
  if (hora >= 5 && hora < 12) return 'Bom dia';
  if (hora >= 12 && hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

function temIntencaoCompraImovel(texto) {
  if (!texto) return false;
  const limpo = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const gatilhos = [
    'quero saber mais',
    'mais informacoes',
    'mais detalhes',
    'tenho interesse',
    'gostaria de saber',
    'ilha pura',
    'park veredas',
    'veredas',
    'nova olaria',
    'empreendimento',
    'apartamento',
    'lancamento',
    'financiar',
    'minha casa'
  ];
  return gatilhos.some((g) => limpo.includes(g));
}

function detectarEmpreendimentoDireto(texto) {
  if (!texto) return null;
  const limpo = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (limpo.includes('ilha pura')) return 'ilha-pura';
  if (/\boro\b/.test(limpo)) return 'oro';
  if (/\bpura\b/.test(limpo)) return 'pura';
  if (/\belos\b/.test(limpo)) return 'elos';
  if (/\bastra\b/.test(limpo)) return 'astra';
  if (limpo.includes('veredas')) return 'veredas';
  if (limpo.includes('olaria') || limpo.includes('zona norte')) return 'zona-norte';
  return null;
}

const filaMensagens = new Map();
const processandoJid = new Set();
const TEMPO_BUFFER_MS = 9000;

function agendarProcessamento(sock, jid, textoNovo, temMidiaOuDoc) {
  if (filaMensagens.has(jid)) {
    const registro = filaMensagens.get(jid);
    clearTimeout(registro.timer);
    if (textoNovo) registro.textos.push(textoNovo);
    if (temMidiaOuDoc) registro.temMidiaOuDoc = true;

    registro.timer = setTimeout(() => executarFila(sock, jid), TEMPO_BUFFER_MS);
  } else {
    const registro = {
      textos: textoNovo ? [textoNovo] : [],
      temMidiaOuDoc: temMidiaOuDoc,
      timer: setTimeout(() => executarFila(sock, jid), TEMPO_BUFFER_MS)
    };
    filaMensagens.set(jid, registro);
  }
}

async function executarFila(sock, jid) {
  const registro = filaMensagens.get(jid);
  if (!registro) return;

  if (processandoJid.has(jid)) {
    registro.timer = setTimeout(() => executarFila(sock, jid), 2500);
    return;
  }

  filaMensagens.delete(jid);
  processandoJid.add(jid);

  try {
    const textoConsolidado = registro.textos.join('\n').trim();
    await processarFluxo(sock, jid, textoConsolidado, registro.temMidiaOuDoc);
  } catch (err) {
    console.error(`Erro no fluxo de ${jid}:`, err);
  } finally {
    processandoJid.delete(jid);
  }
}

// ============================================================================
// 4. ENVIO ÁGIL (4 A 7 SEGUNDOS), GROQ E BOOKS EM PDF / FOTOS ORO
// ============================================================================
function gerarDelayAgil() {
  return Math.floor(Math.random() * (7000 - 4000 + 1)) + 4000;
}

async function enviarMensagemCurta(sock, jid, texto) {
  await sock.presenceSubscribe(jid);
  await delay(600);
  await sock.sendPresenceUpdate('composing', jid);
  await delay(gerarDelayAgil());
  await sock.sendPresenceUpdate('paused', jid);
  await sock.sendMessage(jid, { text: texto });
}

async function chamarGroqTexto(prompt, exigirJson = false) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY não configurada no .env');
  }

  const resModelos = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { 'Authorization': `Bearer ${process.env.GROQ_API_KEY}` }
  });
  const listaModelos = await resModelos.json();
  const idsAtivos = (listaModelos.data || [])
    .map((m) => m.id)
    .filter((id) => !id.includes('whisper') && !id.includes('guard') && !id.includes('tts'));

  const preferencias = [
    'openai/gpt-oss-120b',
    'qwen/qwen3-32b',
    'meta-llama/llama-4-scout-17b-16e-instruct',
    'llama-3.1-8b-instant'
  ];

  const modeloEscolhido =
    preferencias.find((p) => idsAtivos.includes(p)) ||
    idsAtivos[0] ||
    'llama-3.1-8b-instant';

  const body = {
    model: modeloEscolhido,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1
  };

  if (exigirJson) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const erroTexto = await res.text();
    throw new Error(`Erro Groq (${res.status}): ${erroTexto}`);
  }

  const data = await res.json();
  return data.choices[0].message.content;
}

async function transcreverAudioComGroq(msg) {
  try {
    const buffer = await downloadMediaMessage(msg, 'buffer', {});
    const formData = new FormData();
    formData.append('file', new Blob([buffer], { type: 'audio/ogg' }), 'audio.ogg');
    formData.append('model', 'whisper-large-v3-turbo');
    formData.append('language', 'pt');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${process.env.GROQ_API_KEY}` },
      body: formData
    });

    const data = await res.json();
    return data.text?.trim() || '[Cliente enviou um áudio]';
  } catch (err) {
    console.error('Erro ao transcrever áudio na Groq:', err);
    return '[Cliente enviou um áudio]';
  }
}

async function enviarBooksPDF(sock, jid, chaveCatalogo) {
  const item = CATALOGO_BOOKS[chaveCatalogo];
  if (!item) {
    console.warn(`⚠️ Empreendimento sem mídia cadastrada: ${chaveCatalogo}`);
    return;
  }

  for (const arquivo of item.arquivos) {
    const caminhoAbsoluto = path.resolve(arquivo.caminho);
    if (!fs.existsSync(caminhoAbsoluto)) {
      console.warn(`⚠️ Arquivo não encontrado na pasta: ${caminhoAbsoluto}`);
      continue;
    }

    const buffer = fs.readFileSync(caminhoAbsoluto);
    if (arquivo.tipo === 'image') {
      await sock.sendMessage(jid, { image: buffer });
    } else {
      await sock.sendMessage(jid, {
        document: buffer,
        mimetype: 'application/pdf',
        fileName: arquivo.nomeArquivo
      });
    }
    await delay(1200);
  }
}

// ============================================================================
// 5. EXTRAÇÃO ESTRUTURADA VIA IA (SOMENTE DADOS OBJETIVOS)
// ============================================================================
async function extrairDadosCliente(mensagemCliente, lead) {
  const prompt = `
Extraia apenas dados objetivos da mensagem do cliente abaixo. Não invente informações.
Etapa atual: ${lead.etapa}

Retorne APENAS um JSON válido com esta estrutura:
{
  "quer_humano": boolean (APENAS true se o cliente pedir explicitamente para falar com atendente, corretor ou humano),
  "perguntou_preco": boolean (true se perguntar valor, preço, quanto custa ou parcela),
  "nome_cliente": string ou null (APENAS se o cliente realmente disse o próprio nome próprio, caso contrário null),
  "empreendimento": "ilha-pura" | "oro" | "pura" | "elos" | "astra" | "veredas" | "zona-norte" | null,
  "quartos": string ou null,
  "tipo_trabalho": "formal" | "informal" | null,
  "renda_total_somada": number ou null (some APENAS os salários/rendas informados, ignore despesas ou pensões),
  "composicao_renda": boolean,
  "filho_menor": string ou null,
  "estado_civil": string ou null,
  "data_nascimento": string ou null
}

Mensagem do cliente:
"${mensagemCliente}"
`;

  const resposta = await chamarGroqTexto(prompt, true);
  return JSON.parse(resposta);
}

// ============================================================================
// 6. MÁQUINA DE ESTADOS BIFURCADA (ILHA PURA VS. DEMAIS EMPREENDIMENTOS)
// ============================================================================
async function processarFluxo(sock, jid, textoMensagem, temMidiaOuDoc) {
  let { data: lead, error: erroBusca } = await supabase
    .from('leads_imobiliarios')
    .select('*')
    .eq('telefone', jid)
    .maybeSingle();

  if (erroBusca) {
    console.error('❌ Erro ao buscar no Supabase:', erroBusca.message);
    return;
  }

  // CONTATO NOVO: Só ativa se demonstrar intenção real de comprar imóvel
  if (!lead) {
    if (!temIntencaoCompraImovel(textoMensagem)) {
      console.log(`⏭️ Ignorando conversa não-comercial de ${jid}: "${textoMensagem}"`);
      return;
    }

    const empInicial = detectarEmpreendimentoDireto(textoMensagem);
    const { data: novoLead, error: erroInsert } = await supabase
      .from('leads_imobiliarios')
      .insert([{
        telefone: jid,
        etapa: 'INICIO',
        empreendimento_interesse: empInicial
      }])
      .select()
      .single();

    if (erroInsert || !novoLead) {
      console.error('❌ Erro ao criar lead no Supabase:', erroInsert?.message);
      return;
    }
    lead = novoLead;
  }

  await supabase
    .from('leads_imobiliarios')
    .update({ ultima_interacao: new Date().toISOString(), followup_enviado: 0 })
    .eq('telefone', jid);

  if (lead.atendimento_humano) return;

  // Recebimento de documentos na etapa final -> Transbordo para Adriana
  if (lead.etapa === 'AGUARDANDO_DOCUMENTOS' && temMidiaOuDoc) {
    await enviarMensagemCurta(
      sock,
      jid,
      'Documentos recebidos! A *Adriana* vai analisar tudo e entrar em contato com você em breve.'
    );

    await supabase
      .from('leads_imobiliarios')
      .update({ atendimento_humano: true, etapa: 'CONCLUIDO_HANDOFF' })
      .eq('telefone', jid);

    if (process.env.NUMERO_ADRIANA) {
      await sock.sendMessage(process.env.NUMERO_ADRIANA, {
        text:
          `🔔 *Lead com Documentos Recebidos!*\n` +
          `Nome: ${lead.nome || 'Não informado'}\n` +
          `WhatsApp: ${jid.split('@')[0]}\n` +
          `Empreendimento: ${lead.empreendimento_interesse || 'Não definido'}\n` +
          `Renda Total: R$ ${lead.renda_bruta} (${lead.composicao_renda ? 'Composição' : 'Individual'})\n` +
          `Regime: ${lead.tipo_trabalho}\n` +
          `Nascimento: ${lead.data_nascimento}`
      });
    }
    return;
  }

  const dados = await extrairDadosCliente(textoMensagem || '[Enviou arquivo]', lead);

  const pediuHumanoExplicito = /atendente|corretor|corretora|humano|pessoa real|falar com algu[eé]m/i.test(textoMensagem);
  if (dados.quer_humano && pediuHumanoExplicito) {
    await enviarMensagemCurta(sock, jid, 'A Adriana entrará em contato com você por aqui em instantes.');
    await supabase.from('leads_imobiliarios').update({ atendimento_humano: true }).eq('telefone', jid);
    if (process.env.NUMERO_ADRIANA) {
      await sock.sendMessage(process.env.NUMERO_ADRIANA, {
        text: `⚠️ *Cliente pediu atendimento humano!*\nWhatsApp: ${jid.split('@')[0]}\nMensagem: "${textoMensagem}"`
      });
    }
    return;
  }

  const empAtual = detectarEmpreendimentoDireto(textoMensagem) || dados.empreendimento || lead.empreendimento_interesse;
  const isIlhaPura = ['ilha-pura', 'oro', 'pura', 'elos', 'astra'].includes(empAtual);

  // ==========================================================================
  // FLUXO A: CLIENTES ILHA PURA (ALTO PADRÃO - NUNCA FALA DE MCMV)
  // ==========================================================================
  if (isIlhaPura) {
    if (lead.etapa === 'INICIO') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Olá! Tudo bem? Aqui é a Adriana Balbino, especialista no Ilha Pura.'
      );
      await enviarMensagemCurta(
        sock,
        jid,
        'O bairro planejado está com oportunidades excelentes, tanto para morar quanto para investir. Qual é o seu objetivo principal hoje?'
      );

      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_QUARTOS', empreendimento_interesse: empAtual })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_QUARTOS') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Perfeito. Para eu filtrar apenas as plantas que fazem sentido para você: você busca apartamentos de 2, 3 ou 4 quartos/suítes? Alguma preferência por vista ou metragem?'
      );

      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_APRESENTACAO', empreendimento_interesse: empAtual })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_APRESENTACAO') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Perfeito. Temos unidades muito bem posicionadas nessa configuração. Segue a apresentação:'
      );

      const chaveBook = ['oro', 'pura', 'elos', 'astra'].includes(empAtual) ? empAtual : 'ilha-pura';
      await enviarBooksPDF(sock, jid, chaveBook);

      await supabase
        .from('leads_imobiliarios')
        .update({
          etapa: 'IP_INVESTIMENTO',
          quartos_interesse: dados.quartos || textoMensagem,
          ultima_interacao: new Date().toISOString()
        })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_INVESTIMENTO') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Por gentileza, qual a faixa ideal de investimento que você pretende trabalhar?'
      );
      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_PAGAMENTO' })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_PAGAMENTO') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Prefere fluxo direto durante a obra, financiamento ou à vista?'
      );
      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_VISITA' })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_VISITA') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Já separei duas unidades que encaixam exatamente no que você busca. Como o Ilha Pura tem um parque e áreas de lazer que vale a pena sentir pessoalmente, você prefere conhecer o decorado amanhã às 10h ou às 16h?'
      );
      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_CONCLUIDO', atendimento_humano: true })
        .eq('telefone', jid);

      if (process.env.NUMERO_ADRIANA) {
        await sock.sendMessage(process.env.NUMERO_ADRIANA, {
          text: `💎 *Lead Ilha Pura pronto para agendamento!*\nWhatsApp: ${jid.split('@')[0]}\nÚltima resposta: "${textoMensagem}"`
        });
      }
      return;
    }
  }

  // ==========================================================================
  // FLUXO B: DEMAIS EMPREENDIMENTOS (OBJETIVO, CURTO E SÓ PDF)
  // ==========================================================================
  if (dados.perguntou_preco) {
    await enviarMensagemCurta(
      sock,
      jid,
      'Sobre valores e condições, a *Adriana* entrará em contato com você após a análise de crédito.'
    );
  }

  if (lead.etapa === 'INICIO') {
    const saudacao = obterSaudacaoHorario();
    await enviarMensagemCurta(sock, jid, `${saudacao}! Qual é o seu nome, por favor?`);

    await supabase
      .from('leads_imobiliarios')
      .update({
        etapa: 'PEDIR_QUARTOS',
        empreendimento_interesse: empAtual
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'PEDIR_QUARTOS') {
    const nomeValido = dados.nome_cliente && dados.nome_cliente.length <= 25 ? dados.nome_cliente : null;
    const msgSaudacaoNome = nomeValido
      ? `Vou seguir com seu atendimento, ${nomeValido}.`
      : 'Perfeito, vou seguir com seu atendimento.';

    await enviarMensagemCurta(sock, jid, msgSaudacaoNome);
    await enviarMensagemCurta(sock, jid, 'Você busca com 1 ou 2 quartos, ou mais?');

    await supabase
      .from('leads_imobiliarios')
      .update({
        nome: nomeValido,
        etapa: 'ENVIAR_BOOK',
        empreendimento_interesse: empAtual
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'ENVIAR_BOOK') {
    await enviarMensagemCurta(sock, jid, 'Segue a apresentação.');
    if (empAtual) {
      await enviarBooksPDF(sock, jid, empAtual);
    }

    await enviarMensagemCurta(
      sock,
      jid,
      'Você já fez avaliação de crédito alguma vez ou conhece o programa Minha Casa, Minha Vida?'
    );

    await supabase
      .from('leads_imobiliarios')
      .update({
        quartos_interesse: dados.quartos || textoMensagem,
        etapa: 'PERGUNTA_1_TRABALHO',
        empreendimento_interesse: empAtual
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'PERGUNTA_1_TRABALHO') {
    await enviarMensagemCurta(
      sock,
      jid,
      'Vou te fazer 5 perguntas rápidas para entender seu perfil:\n\n Trabalha de carteira assinada ou é autônomo?'
    );
    await supabase
      .from('leads_imobiliarios')
      .update({ etapa: 'PERGUNTA_2_RENDA' })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'PERGUNTA_2_RENDA') {
    const isAutonomo =
      dados.tipo_trabalho === 'informal' ||
      /autonom|autônom|informal/i.test(textoMensagem);

    await enviarMensagemCurta(
      sock,
      jid,
      'Qual a renda bruta? (Se for compor renda com mais alguém, pode informar a soma ou o valor de cada um)'
    );

    await supabase
      .from('leads_imobiliarios')
      .update({
        tipo_trabalho: isAutonomo ? 'informal' : 'formal',
        etapa: 'PERGUNTA_3_FILHO'
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'PERGUNTA_3_FILHO') {
    let rendaSomada = dados.renda_total_somada;
    if (!rendaSomada) {
      const matches = textoMensagem.replace(/\./g, '').replace(',', '.').match(/\d+(\.\d+)?/g);
      if (matches) {
        rendaSomada = matches
          .map(Number)
          .filter((n) => n >= 500)
          .reduce((acc, val) => acc + val, 0);
      }
    }

    const temComposicao =
      dados.composicao_renda ||
      /espos|marid|noiv|companheir|mãe|mae|pai|irmã|irmao|junt|som|compor/i.test(textoMensagem);

    await enviarMensagemCurta(sock, jid, 'Possui filho menor de idade?');

    await supabase
      .from('leads_imobiliarios')
      .update({
        renda_bruta: rendaSomada || 0,
        composicao_renda: temComposicao,
        etapa: 'PERGUNTA_4_ESTADO_CIVIL'
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'PERGUNTA_4_ESTADO_CIVIL') {
    await enviarMensagemCurta(sock, jid, 'Qual seu estado civil?');
    await supabase
      .from('leads_imobiliarios')
      .update({
        possui_filho_menor: dados.filho_menor || textoMensagem,
        etapa: 'PERGUNTA_5_NASCIMENTO'
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'PERGUNTA_5_NASCIMENTO') {
    const perguntaNasc = lead.composicao_renda
      ? 'Qual a data de nascimento dos compradores?'
      : 'Qual a data de nascimento do comprador?';

    await enviarMensagemCurta(sock, jid, perguntaNasc);
    await supabase
      .from('leads_imobiliarios')
      .update({
        estado_civil: dados.estado_civil || textoMensagem,
        etapa: 'RESULTADO_QUALIFICACAO'
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'RESULTADO_QUALIFICACAO') {
    const dataNasc = dados.data_nascimento || textoMensagem;
    const rendaFinal = Number(lead.renda_bruta) || 0;
    const isInformal = lead.tipo_trabalho === 'informal';

    const resumoPerfil = rendaFinal <= 13000
      ? 'Com esse perfil você se enquadra no *Minha Casa, Minha Vida*! Para vermos o valor exato que a Caixa libera, precisamos fazer a análise de crédito sem compromisso.'
      : 'Você tem ótimo perfil para o empreendimento! Para vermos o fluxo exato de pagamento, precisamos fazer a análise de crédito sem compromisso.';

    const obsComposicao = lead.composicao_renda
      ? '\n\n⚠️ *Como haverá composição de renda, envie os documentos dos dois compradores.*'
      : '';

    const listaDocs = (isInformal ? DOCS_RENDA_INFORMAL : DOCS_RENDA_FORMAL) + obsComposicao;

    await enviarMensagemCurta(sock, jid, resumoPerfil);
    await enviarMensagemCurta(sock, jid, listaDocs);

    await supabase
      .from('leads_imobiliarios')
      .update({
        data_nascimento: dataNasc,
        etapa: 'AGUARDANDO_DOCUMENTOS'
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'AGUARDANDO_DOCUMENTOS') {
    await enviarMensagemCurta(
      sock,
      jid,
      'Pode enviar os documentos por aqui mesmo. Assim que você enviar, a *Adriana* entrará em contato para dar andamento!'
    );
  }
}

// ============================================================================
// 7. MOTOR PERSISTENTE: TIMER DE 5 MIN (ILHA PURA) + FOLLOW-UP 24H
// ============================================================================
function iniciarMotoresAgendados(sock) {
  cron.schedule('* * * * *', async () => {
    const limite5Min = new Date(Date.now() - 5 * 60 * 1000).toISOString();

    const { data: leadsIlhaPura } = await supabase
      .from('leads_imobiliarios')
      .select('telefone')
      .eq('etapa', 'IP_INVESTIMENTO')
      .eq('atendimento_humano', false)
      .lt('ultima_interacao', limite5Min);

    if (!leadsIlhaPura || leadsIlhaPura.length === 0) return;

    for (const item of leadsIlhaPura) {
      if (processandoJid.has(item.telefone) || filaMensagens.has(item.telefone)) continue;

      await enviarMensagemCurta(
        sock,
        item.telefone,
        'Por gentileza, qual a faixa ideal de investimento que você pretende trabalhar?'
      );

      await supabase
        .from('leads_imobiliarios')
        .update({
          etapa: 'IP_PAGAMENTO',
          ultima_interacao: new Date().toISOString()
        })
        .eq('telefone', item.telefone);
    }
  });

  cron.schedule('0 * * * *', async () => {
    const limite24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const { data: leadsInativos } = await supabase
      .from('leads_imobiliarios')
      .select('*')
      .eq('atendimento_humano', false)
      .lt('ultima_interacao', limite24h)
      .lt('followup_enviado', 2);

    if (!leadsInativos || leadsInativos.length === 0) return;

    for (const lead of leadsInativos) {
      const saudacao = obterSaudacaoHorario();
      const nome = lead.nome ? `, ${lead.nome}` : '';
      const msgFollowUp = lead.etapa === 'AGUARDANDO_DOCUMENTOS'
        ? `${saudacao}${nome}! Conseguiu separar os documentos para a análise de crédito? Assim que enviar por aqui, a Adriana já dá seguimento para você.`
        : `${saudacao}${nome}! Tudo bem? Ainda tem interesse em conhecer as condições do empreendimento?`;

      await enviarMensagemCurta(sock, lead.telefone, msgFollowUp);

      await supabase
        .from('leads_imobiliarios')
        .update({
          followup_enviado: lead.followup_enviado + 1,
          ultima_interacao: new Date().toISOString()
        })
        .eq('telefone', lead.telefone);
    }
  });
}

// ============================================================================
// 8. INICIALIZAÇÃO DO WHATSAPP (BAILEYS)
// ============================================================================
async function iniciarBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.macOS('Desktop'),
    printQRInTerminal: false
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      console.log('📲 Escaneie o QR Code abaixo no WhatsApp da Adriana:');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'close') {
      const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
      console.log('⚠️ Conexão fechada. Código:', statusCode);
      const deveReconectar = statusCode !== DisconnectReason.loggedOut;
      if (deveReconectar) iniciarBot();
    } else if (connection === 'open') {
      console.log('✅ Agente Imobiliário Adriana Balbino (Fluxo Ágil e Refinado) conectado!');
      iniciarMotoresAgendados(sock);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    const CONTATOS_IGNORADOS = [
      // Adicione aqui números de corretores (ex: Suzana) ou familiares no formato '55219XXXXXXXX@s.whatsapp.net'
    ];

    for (const msg of messages) {
      if (!msg.message) continue;

      const jid = msg.key.remoteJid;
      if (jid.endsWith('@g.us') || jid === 'status@broadcast') continue;
      if (CONTATOS_IGNORADOS.includes(jid)) continue;

      if (msg.key.fromMe) {
        const temConteudoManual = Boolean(
          msg.message.conversation ||
          msg.message.extendedTextMessage?.text ||
          msg.message.audioMessage
        );
        if (temConteudoManual) {
          await supabase
            .from('leads_imobiliarios')
            .update({ atendimento_humano: true })
            .eq('telefone', jid);
        }
        continue;
      }

      let texto =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        msg.message.imageMessage?.caption ||
        msg.message.documentMessage?.caption ||
        '';

      if (msg.message.audioMessage) {
        texto = await transcreverAudioComGroq(msg);
      }

      const temMidiaOuDoc = Boolean(
        msg.message.imageMessage ||
        msg.message.documentMessage ||
        msg.message.documentWithCaptionMessage
      );

      agendarProcessamento(sock, jid, texto, temMidiaOuDoc);
    }
  });
}

iniciarBot();
