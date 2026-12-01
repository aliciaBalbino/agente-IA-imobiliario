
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
// 1. CATÁLOGO EXCLUSIVO DE BOOKS EM PDF + ÁUDIO DE ABORDAGEM PARK VEREDAS
// ============================================================================
const AUDIO_ABORDAGEM_VEREDAS = './midias/veredas/abordagem-veredas.ogg';

const CATALOGO_BOOKS = {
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
  oro: {
    nome: 'Oro (Ilha Pura - Barra Olímpica)',
    isIlhaPura: true,
    arquivos: [
      { tipo: 'document', caminho: './midias/ilha-pura/pura.pdf', nomeArquivo: 'Apresentacao_Pura_Ilha_Pura.pdf' }
    ]
  },
  'ilha-pura': {
    nome: 'Ilha Pura (Barra Olímpica)',
    isIlhaPura: true,
    arquivos: [
      { tipo: 'document', caminho: './midias/ilha-pura/pura.pdf', nomeArquivo: 'Apresentacao_Pura_Ilha_Pura.pdf' }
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
- RG e CPF (imagem ou PDF)
- Certidão de nascimento ou casamento (imagem ou PDF)
- Comprovante de residência (imagem ou PDF)
- 3 últimos contracheques (imagem ou PDF)
- CTPS digital (imagem ou PDF)
- Extrato FGTS atual (imagem ou PDF)
- Declaração de IR completa com recibo (imagem ou PDF, se declarar)
- E-mail (digite aqui no chat)

Pode enviar por aqui mesmo. Assim que você concluir o envio de todos os itens, a *Adriana* entrará em contato para dar andamento!`;

const DOCS_RENDA_INFORMAL = `✅ *Documentos (Renda Informal / Autônomo):*
- RG e CPF (imagem ou PDF)
- Certidão de nascimento ou casamento (imagem ou PDF)
- Comprovante de residência (imagem ou PDF)
- CTPS digital (imagem ou PDF)
- Imposto de renda (imagem ou PDF, se declarar)
- E-mail (digite aqui no chat)
- 12 últimos meses de extratos bancários em *PDF* (⚠️ obrigatório ser arquivo PDF, não pode ser print/imagem)

Pode enviar por aqui mesmo. Assim que você concluir o envio de todos os itens, a *Adriana* entrará em contato para dar andamento!`;

// ============================================================================
// 3. UTILITÁRIOS: HORÁRIO, GATILHO DE LEAD, EXTRAÇÃO DE E-MAIL E BUFFER
// ============================================================================
function obterSaudacaoHorario() {
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const hora = agora.getHours();
  if (hora >= 5 && hora < 12) return 'Bom dia';
  if (hora >= 12 && hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

function extrairEmailTexto(texto) {
  if (!texto) return null;
  const match = texto.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0].toLowerCase() : null;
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
    'veredas'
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

function agendarProcessamento(sock, jid, dadosMsg) {
  if (filaMensagens.has(jid)) {
    const registro = filaMensagens.get(jid);
    clearTimeout(registro.timer);
    if (dadosMsg.texto) registro.textos.push(dadosMsg.texto);
    registro.qtdImagens += dadosMsg.qtdImagens;
    registro.qtdPdfs += dadosMsg.qtdPdfs;
    if (dadosMsg.whatsappReal && !registro.whatsappReal) {
      registro.whatsappReal = dadosMsg.whatsappReal;
    }

    registro.timer = setTimeout(() => executarFila(sock, jid), TEMPO_BUFFER_MS);
  } else {
    const registro = {
      textos: dadosMsg.texto ? [dadosMsg.texto] : [],
      qtdImagens: dadosMsg.qtdImagens,
      qtdPdfs: dadosMsg.qtdPdfs,
      whatsappReal: dadosMsg.whatsappReal || null,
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
    await processarFluxo(sock, jid, textoConsolidado, {
      qtdImagens: registro.qtdImagens,
      qtdPdfs: registro.qtdPdfs,
      whatsappReal: registro.whatsappReal
    });
  } catch (err) {
    console.error(`Erro no fluxo de ${jid}:`, err);
  } finally {
    processandoJid.delete(jid);
  }
}

// ============================================================================
// 4. ENVIO ÁGIL (4 A 7 SEGUNDOS), ÁUDIO PTT, GROQ BLINDADO E BOOKS EM PDF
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

async function enviarAudioPTT(sock, jid, caminhoArquivo) {
  const caminhoAbsoluto = path.resolve(caminhoArquivo);
  if (!fs.existsSync(caminhoAbsoluto)) {
    console.warn(`⚠️ Áudio não encontrado em: ${caminhoAbsoluto}`);
    return false;
  }

  const ext = path.extname(caminhoAbsoluto).toLowerCase();
  const mimetypeMap = {
    '.ogg': 'audio/ogg; codecs=opus',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.wav': 'audio/wav'
  };

  await sock.presenceSubscribe(jid);
  await delay(600);
  await sock.sendPresenceUpdate('recording', jid);
  await delay(gerarDelayAgil());
  await sock.sendPresenceUpdate('paused', jid);

  const bufferAudio = fs.readFileSync(caminhoAbsoluto);
  await sock.sendMessage(jid, {
    audio: bufferAudio,
    mimetype: mimetypeMap[ext] || 'audio/ogg; codecs=opus',
    ptt: true
  });
  return true;
}

async function chamarGroqTexto(prompt, exigirJson = false) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY não configurada no .env');
  }

  const modelosOrdenados = [
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant'
  ];

  let ultimoErro = null;

  for (const modelo of modelosOrdenados) {
    try {
      const body = {
        model: modelo,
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
    } catch (err) {
      ultimoErro = err;
      console.warn(`⚠️ Falha no modelo ${modelo}, tentando próximo...`, err.message);
    }
  }

  throw ultimoErro;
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
    await sock.sendMessage(jid, {
      document: buffer,
      mimetype: 'application/pdf',
      fileName: arquivo.nomeArquivo
    });
    await delay(1200);
  }
}

// ============================================================================
// 5. EXTRAÇÃO ESTRUTURADA VIA IA (BLINDADA CONTRA FALHA DE JSON)
// ============================================================================
async function extrairDadosCliente(mensagemCliente, lead) {
  const fallback = {
    quer_humano: false,
    perguntou_preco: /valor|pre[çc]o|quanto custa|parcela/i.test(mensagemCliente),
    nome_cliente: null,
    empreendimento: detectarEmpreendimentoDireto(mensagemCliente),
    quartos: null,
    tipo_trabalho: null,
    renda_total_somada: null,
    composicao_renda: false,
    filho_menor: null,
    estado_civil: null,
    data_nascimento: null
  };

  try {
    const prompt = `
Extraia apenas dados objetivos da mensagem do cliente abaixo. Não invente informações.
Etapa atual: ${lead.etapa}

Retorne APENAS um JSON válido com esta estrutura:
{
  "quer_humano": boolean,
  "perguntou_preco": boolean,
  "nome_cliente": string ou null,
  "empreendimento": "ilha-pura" | "oro" | "pura" | "elos" | "astra" | "veredas" | "zona-norte" | null,
  "quartos": string ou null,
  "tipo_trabalho": "formal" | "informal" | null,
  "renda_total_somada": number ou null,
  "composicao_renda": boolean,
  "filho_menor": string ou null,
  "estado_civil": string ou null,
  "data_nascimento": string ou null
}

Mensagem do cliente:
"${mensagemCliente}"
`;

    const resposta = await chamarGroqTexto(prompt, true);
    const jsonLimpo = resposta.replace(/```json|```/g, '').trim();
    return { ...fallback, ...JSON.parse(jsonLimpo) };
  } catch (err) {
    console.error('⚠️ Fallback ativado na extração de dados:', err.message);
    return fallback;
  }
}

// ============================================================================
// 6. MÁQUINA DE ESTADOS BIFURCADA + VALIDAÇÃO RIGOROSA DE DOCUMENTOS
// ============================================================================
async function processarFluxo(sock, jid, textoMensagem, midiaInfo) {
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
        whatsapp_real: midiaInfo.whatsappReal || jid.split('@')[0],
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

  const updateBase = {
    ultima_interacao: new Date().toISOString(),
    followup_enviado: 0
  };
  if (midiaInfo.whatsappReal && !lead.whatsapp_real) {
    updateBase.whatsapp_real = midiaInfo.whatsappReal;
  }

  await supabase
    .from('leads_imobiliarios')
    .update(updateBase)
    .eq('telefone', jid);

  if (lead.atendimento_humano) return;

  // ==========================================================================
  // ETAPA FINAL: CONFERÊNCIA RIGOROSA DE DOCUMENTOS (FOTOS, PDFs E E-MAIL)
  // ==========================================================================
  if (lead.etapa === 'AGUARDANDO_DOCUMENTOS') {
    const emailDetectado = extrairEmailTexto(textoMensagem) || lead.email_cliente;
    const totalImagens = (lead.docs_arquivos_qtd || 0) + midiaInfo.qtdImagens;
    const totalPdfs = (lead.docs_pdfs_qtd || 0) + midiaInfo.qtdPdfs;
    const totalGeralArquivos = totalImagens + totalPdfs;

    const isInformal = lead.tipo_trabalho === 'informal';
    const multiplicador = lead.composicao_renda ? 2 : 1;

    const minArquivosTotal = (isInformal ? 5 : 6) * multiplicador;
    const minPdfsObrigatorios = (isInformal ? 1 : 0) * multiplicador;

    await supabase
      .from('leads_imobiliarios')
      .update({
        docs_arquivos_qtd: totalImagens,
        docs_pdfs_qtd: totalPdfs,
        email_cliente: emailDetectado
      })
      .eq('telefone', jid);

    const faltamItens = [];

    if (isInformal && totalPdfs < minPdfsObrigatorios) {
      if (midiaInfo.qtdImagens > 0 && midiaInfo.qtdPdfs === 0) {
        faltamItens.push('os *12 últimos meses de extratos bancários em arquivo PDF* (não pode ser imagem/print)');
      } else {
        faltamItens.push('os *12 últimos meses de extratos bancários em PDF*');
      }
    }

    if (totalGeralArquivos < minArquivosTotal) {
      const qtdFaltante = minArquivosTotal - totalGeralArquivos;
      faltamItens.push(`mais *${qtdFaltante} documento(s)* da lista (RG/CPF, certidão, comprovante de residência, CTPS${isInformal ? '' : ', contracheques e FGTS'})`);
    }

    if (!emailDetectado) {
      faltamItens.push('o seu *e-mail* digitado aqui em texto');
    }

    if (faltamItens.length > 0) {
      const avisoFaltante =
        `Recebi o que você enviou até agora! 👍\n\n` +
        `Para eu liberar a sua análise com a *Adriana*, ainda falta você enviar:\n` +
        faltamItens.map((item) => `• ${item}`).join('\n');

      await enviarMensagemCurta(sock, jid, avisoFaltante);
      return;
    }

    await enviarMensagemCurta(
      sock,
      jid,
      'Perfeito, recebi todos os documentos e o seu e-mail! A *Adriana* vai analisar tudo e entrar em contato com você em breve.'
    );

    await supabase
      .from('leads_imobiliarios')
      .update({ atendimento_humano: true, etapa: 'CONCLUIDO_HANDOFF' })
      .eq('telefone', jid);

    if (process.env.NUMERO_ADRIANA) {
      const telExibicao = lead.whatsapp_real || midiaInfo.whatsappReal || jid.split('@')[0];
      await sock.sendMessage(process.env.NUMERO_ADRIANA, {
        text:
          `🔔 *Lead com Documentação Completa!*\n` +
          `Nome: ${lead.nome || 'Não informado'}\n` +
          `WhatsApp: ${telExibicao}\n` +
          `E-mail: ${emailDetectado}\n` +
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
        text: `⚠️ *Cliente pediu atendimento humano!*\nWhatsApp: ${lead.whatsapp_real || jid.split('@')[0]}\nMensagem: "${textoMensagem}"`
      });
    }
    return;
  }

  const empAtual = detectarEmpreendimentoDireto(textoMensagem) || dados.empreendimento || lead.empreendimento_interesse;
  const jaEstaNoFluxoIP = Boolean(lead.etapa && lead.etapa.startsWith('IP_'));
  const isIlhaPura = jaEstaNoFluxoIP || ['ilha-pura', 'oro', 'pura', 'elos', 'astra'].includes(empAtual);

  // ==========================================================================
  // FLUXO A: CLIENTES ILHA PURA (ASSISTENTE DA GERENTE + GOOGLE APPOINTMENTS)
  // ==========================================================================
  if (isIlhaPura) {
    const empParaSalvar = ['ilha-pura', 'oro', 'pura', 'elos', 'astra'].includes(empAtual)
      ? empAtual
      : (lead.empreendimento_interesse || 'ilha-pura');

    if (lead.etapa === 'INICIO') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Olá! Sou assistente da gerente imobiliária *Adriana Balbino*, especialista no *Ilha Pura*. O bairro planejado tem excelentes opções para morar ou investir. Qual é o seu objetivo hoje?'
      );

      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_QUARTOS', empreendimento_interesse: empParaSalvar })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_QUARTOS') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Perfeito. Para filtrar as plantas ideais: você busca 2, 3 ou 4 quartos/suítes? Alguma preferência de vista ou metragem?'
      );

      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_APRESENTACAO', empreendimento_interesse: empParaSalvar })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_APRESENTACAO') {
      await enviarMensagemCurta(
        sock,
        jid,
        'Temos ótimas unidades nessa configuração. Segue a apresentação do Ilha Pura:'
      );

      const chaveBook = ['oro', 'pura', 'elos', 'astra'].includes(empParaSalvar) ? empParaSalvar : 'ilha-pura';
      await enviarBooksPDF(sock, jid, chaveBook);

      await enviarMensagemCurta(
        sock,
        jid,
        'Qual faixa de investimento você pretende trabalhar?'
      );

      await supabase
        .from('leads_imobiliarios')
        .update({
          etapa: 'IP_PAGAMENTO',
          quartos_interesse: dados.quartos || textoMensagem,
          empreendimento_interesse: empParaSalvar,
          ultima_interacao: new Date().toISOString()
        })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_INVESTIMENTO') {
      if (dados.perguntou_preco) {
        await enviarMensagemCurta(
          sock,
          jid,
          'Os valores variam conforme metragem, andar e posição da unidade.'
        );
      }

      await enviarMensagemCurta(
        sock,
        jid,
        'Qual faixa de investimento você pretende trabalhar?'
      );
      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_PAGAMENTO', empreendimento_interesse: empParaSalvar })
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
        .update({ etapa: 'IP_VISITA', empreendimento_interesse: empParaSalvar })
        .eq('telefone', jid);
      return;
    }

    if (lead.etapa === 'IP_VISITA') {
      const linkAgenda = process.env.LINK_AGENDA_ADRIANA || 'https://calendar.google.com';

      await enviarMensagemCurta(
        sock,
        jid,
        `Separei duas unidades dentro do que você busca! Para conhecer o decorado no *Ilha Pura* com a gerente *Adriana Balbino*, você pode escolher o melhor dia e horário direto na agenda dela:\n${linkAgenda}\n\nSe preferir agendar por aqui mesmo (ex: amanhã às *10h* ou às *16h*), me avise qual horário fica melhor para você!`
      );

      await supabase
        .from('leads_imobiliarios')
        .update({
          etapa: 'IP_AGUARDANDO_CONFIRMACAO_VISITA',
          empreendimento_interesse: empParaSalvar,
          atendimento_humano: false
        })
        .eq('telefone', jid);

      if (process.env.NUMERO_ADRIANA) {
        await sock.sendMessage(process.env.NUMERO_ADRIANA, {
          text:
            `⏳ *Lead Ilha Pura - Link de Agenda Enviado*\n` +
            `WhatsApp: ${lead.whatsapp_real || jid.split('@')[0]}\n` +
            `Pagamento/Perfil: *${textoMensagem}*\n` +
            `Aguardando cliente escolher horário na agenda.`
        });
      }
      return;
    }

    if (lead.etapa === 'IP_AGUARDANDO_CONFIRMACAO_VISITA') {
      const confirmouVisita = /confirm|agendei|agendado|marquei|fechado|combinado|10h|16h|amanh[ãa]|sim|ok|beleza|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo|\d{1,2}h/i.test(textoMensagem);

      if (!confirmouVisita) {
        const linkAgenda = process.env.LINK_AGENDA_ADRIANA || 'https://calendar.google.com';
        await enviarMensagemCurta(
          sock,
          jid,
          `Se já escolheu no link (${linkAgenda}), basta me confirmar aqui que já aviso a *Adriana*. Caso prefira outro horário, me diga qual dia e turno fica melhor para você!`
        );
        return;
      }

      await enviarMensagemCurta(
        sock,
        jid,
        'Ótimo! Registrei sua confirmação e já avisei a *Adriana Balbino* para alinhar todos os detalhes da sua visita no *Ilha Pura*.'
      );

      await supabase
        .from('leads_imobiliarios')
        .update({ etapa: 'IP_CONCLUIDO', atendimento_humano: true })
        .eq('telefone', jid);

      if (process.env.NUMERO_ADRIANA) {
        await sock.sendMessage(process.env.NUMERO_ADRIANA, {
          text:
            `💎 *Lead Qualificado - Visita Ilha Pura Confirmada!*\n` +
            `WhatsApp: ${lead.whatsapp_real || jid.split('@')[0]}\n` +
            `Confirmação do cliente: *${textoMensagem}*`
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
    // Exceção Park Veredas: 1ª abordagem via áudio da Adriana, depois segue fluxo comum
    if (empAtual === 'veredas') {
      const enviouAudio = await enviarAudioPTT(sock, jid, AUDIO_ABORDAGEM_VEREDAS);
      if (!enviouAudio) {
        const saudacao = obterSaudacaoHorario();
        await enviarMensagemCurta(sock, jid, `${saudacao}! Tudo bem? Aqui é da equipe da Adriana Balbino, vi seu interesse no Park Veredas!`);
      }

      await supabase
        .from('leads_imobiliarios')
        .update({
          etapa: 'PEDIR_QUARTOS',
          empreendimento_interesse: 'veredas'
        })
        .eq('telefone', jid);
      return;
    }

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
    const isVeredas = (empAtual || lead.empreendimento_interesse) === 'veredas';

    if (isVeredas) {
      await enviarMensagemCurta(sock, jid, 'Você busca com 1 ou 2 quartos, ou mais?');

      await supabase
        .from('leads_imobiliarios')
        .update({
          etapa: 'ENVIAR_BOOK',
          empreendimento_interesse: 'veredas'
        })
        .eq('telefone', jid);
      return;
    }

    const nomeValido = dados.nome_cliente && dados.nome_cliente.length <= 25
      ? dados.nome_cliente
      : null;

    const msgSaudacaoNome = nomeValido
      ? `Vou seguir com seu atendimento, ${nomeValido}.`
      : 'Vou seguir com seu atendimento.';

    await enviarMensagemCurta(sock, jid, msgSaudacaoNome);
    await enviarMensagemCurta(sock, jid, 'Você busca com 1 ou 2 quartos, ou mais?');

    await supabase
      .from('leads_imobiliarios')
      .update({
        nome: nomeValido,
        etapa: 'ENVIAR_BOOK',
        empreendimento_interesse: empAtual || lead.empreendimento_interesse
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'ENVIAR_BOOK') {
    await enviarMensagemCurta(sock, jid, 'Segue a apresentação.');
    const empBook = empAtual || lead.empreendimento_interesse;
    if (empBook) {
      await enviarBooksPDF(sock, jid, empBook);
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
        empreendimento_interesse: empBook
      })
      .eq('telefone', jid);
    return;
  }

  if (lead.etapa === 'PERGUNTA_1_TRABALHO') {
    await enviarMensagemCurta(
      sock,
      jid,
      'Vou te fazer 5 perguntas rápidas para entender seu perfil:\n\n1- Trabalha de carteira assinada ou é autônomo?'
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
      '2- Qual a renda bruta? (Se for compor renda com mais alguém, pode informar a soma ou o valor de cada um)'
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

    await enviarMensagemCurta(sock, jid, '3- Possui filho menor de idade?');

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
    await enviarMensagemCurta(sock, jid, '4- Qual seu estado civil?');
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
      ? '5- Qual a data de nascimento dos compradores?'
      : '5- Qual a data de nascimento do comprador?';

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
      ? '\n\n⚠️ *Como haverá composição de renda, envie os documentos e o e-mail dos dois compradores.*'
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
}

// ============================================================================
// 7. MOTOR PERSISTENTE: TIMER DE 5 MIN (ILHA PURA) + FOLLOW-UP 24H (MÁX 2x)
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

      let msgFollowUp;
      if (lead.etapa === 'AGUARDANDO_DOCUMENTOS') {
        const isInformal = lead.tipo_trabalho === 'informal';
        const avisoPdf = isInformal ? ' (lembrando que os extratos bancários precisam estar em PDF, sem ser print)' : '';
        msgFollowUp = `${saudacao}${nome}! Vi aqui que ainda faltam alguns documentos ou o seu e-mail para concluirmos a análise de crédito${avisoPdf}. Consegue me enviar o restante por aqui?`;
      } else {
        msgFollowUp = `${saudacao}${nome}! Tudo bem? Ainda tem interesse em conhecer as condições do empreendimento?`;
      }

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
      console.log('✅ Agente Imobiliário Adriana Balbino (Fluxo Validado) conectado!');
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
      if (!jid || jid.endsWith('@g.us') || jid.endsWith('@broadcast')) continue;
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
        msg.message.documentWithCaptionMessage?.message?.documentMessage?.caption ||
        '';

      if (msg.message.audioMessage) {
        texto = await transcreverAudioComGroq(msg);
      }

      const docMsg = msg.message.documentMessage || msg.message.documentWithCaptionMessage?.message?.documentMessage;
      const isPdf = Boolean(docMsg && (docMsg.mimetype === 'application/pdf' || (docMsg.fileName && docMsg.fileName.toLowerCase().endsWith('.pdf'))));
      const isImagemOuOutroDoc = Boolean(msg.message.imageMessage || (docMsg && !isPdf));

      const altJid = msg.key.remoteJidAlt || msg.key.participantPn || '';
      const whatsappReal = altJid.includes('@s.whatsapp.net')
        ? altJid.split('@')[0]
        : (jid.includes('@s.whatsapp.net') ? jid.split('@')[0] : null);

      agendarProcessamento(sock, jid, {
        texto,
        qtdImagens: isImagemOuOutroDoc ? 1 : 0,
        qtdPdfs: isPdf ? 1 : 0,
        whatsappReal
      });
    }
  });
}

iniciarBot();