# Agente Imobiliário Inteligente (WhatsApp + IA)

Sistema de automação de pré-vendas e qualificação de leads imobiliários via WhatsApp desenvolvido em Node.js.

## Stack Tecnológica
- **Runtime:** Node.js
- **Integração WhatsApp:** Baileys (@whiskeysockets/baileys)
- **IA & Transcrição de Áudio:** Groq API (LLMs + Whisper)
- **Banco de Dados & Persistência:** PostgreSQL via Supabase
- **Agendamento:** 
ode-cron

## Funcionalidades
- Filtro de intenção comercial para evitar disparos em conversas pessoais ou internas.
- Buffer de mensagens fragmentadas com controle de concorrência por sessão.
- Máquina de estados persistente dividida em dois funis (Alto Padrão vs. Financiamento Habitacional).
- Transcrição automática de áudios enviados pelos leads.
- Transbordo automático (Human-in-the-Loop) com pausa imediata quando o corretor assume a conversa.
