import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../App'
import { adjustUserCoins } from '../lib/gamificationService'
import { 
  FileText, Plus, Trash2, Edit3, 
  Coins, Gift, Users, BarChart3, Calendar, ShieldAlert,
  Clock, Upload, Camera, Sparkles, CheckCircle2, RefreshCw, UserPlus
} from 'lucide-react'
import { processGabaritoImage } from '../lib/ocrService'
import { uploadPdfProva, removerPdfProva, textoValidadePdf } from '../lib/pdfStorage'
import { gerenciarUsuarios } from '../lib/contas'

export default function AdminPanel() {
  const { profile, navigate, refreshProfile } = useApp()
  const [tab, setTab] = useState('simulados')
  const [loading, setLoading] = useState(true)

  // Dados das coleções
  const [simulados, setSimulados] = useState([])
  const [users, setUsers] = useState([])
  const [resgates, setResgates] = useState([])
  const [recompensas, setRecompensas] = useState([])
  const [tentativas, setTentativas] = useState([])
  const [metaMensal, setMetaMensal] = useState({
    meta_simulados: 12,
    meta_xp: 2500,
    recompensa_moedas: 150,
    titulo: 'Ciclo Mensal'
  })

  // Modais de Gestão
  const [showSimuladoModal, setShowSimuladoModal] = useState(false)
  const [editingSimuladoId, setEditingSimuladoId] = useState(null)
  const [showBatchInput, setShowBatchInput] = useState(false)
  const [batchGabaritoInput, setBatchGabaritoInput] = useState('')
  const [showOcrInput, setShowOcrInput] = useState(false)
  const [ocrImageFile, setOcrImageFile] = useState(null)
  const [ocrImagePreview, setOcrImagePreview] = useState(null)
  const [ocrLoading, setOcrLoading] = useState(false)
  const [ocrProgress, setOcrProgress] = useState({ status: '', progress: 0 })
  const [ocrResult, setOcrResult] = useState(null)
  // PDF escolhido no formulário, enviado ao Storage só ao salvar
  const [pdfFile, setPdfFile] = useState(null)
  const [viewGabaritoSimulado, setViewGabaritoSimulado] = useState(null)
  const [showCoinModal, setShowCoinModal] = useState(false)
  const [showRewardModal, setShowRewardModal] = useState(false)
  const [selectedAttemptReport, setSelectedAttemptReport] = useState(null)
  const [attemptAnswers, setAttemptAnswers] = useState([])

  // Modal de Criação de Novo Usuário
  // Janela de confirmação/aviso própria do painel. Substitui confirm(),
  // prompt() e alert(), que alguns navegadores (como o integrado do app)
  // bloqueiam ou respondem "Cancelar" sozinhos.
  const [dialogo, setDialogo] = useState(null)
  const [dialogoSenha, setDialogoSenha] = useState('')
  const abrirDialogo = (opcoes) => new Promise(resolve => {
    setDialogoSenha('')
    setDialogo({ ...opcoes, resolve })
  })
  const fecharDialogo = (valor) => {
    dialogo?.resolve(valor)
    setDialogo(null)
  }
  const pedirConfirmacao = (titulo, mensagem, textoBotao = 'Confirmar', perigo = true) =>
    abrirDialogo({ tipo: 'confirmar', titulo, mensagem, textoBotao, perigo })
  const pedirSenha = (titulo, mensagem) =>
    abrirDialogo({ tipo: 'senha', titulo, mensagem, textoBotao: 'Salvar senha' })
  const avisar = (titulo, mensagem) =>
    abrirDialogo({ tipo: 'aviso', titulo, mensagem, textoBotao: 'OK' })

  const [showCreateUserModal, setShowCreateUserModal] = useState(false)
  const [newUserForm, setNewUserForm] = useState({
    nome: '',
    email: '',
    senha: '',
    perfil_id: null, // preenchido ao dar acesso a um perfil que já existe
    role: 'estudante',
    moedas: 100,
    nivel: 1,
    xp: 0,
    ofensiva: 1
  })

  // Formulário de Criação/Edição de Simulado
  const [simForm, setSimForm] = useState({
    titulo: '',
    materia: 'Conhecimentos Gerais',
    descricao: '',
    duracao_minutos: 180, // Padrão: 3 horas (180 minutos)
    moedas_recompensa: 100,
    xp_recompensa: 300,
    dificuldade: 'Médio',
    pdf_url: '',
    pdf_nome: '',
    pdf_path: null,
    pdf_expira_em: null,
    total_questoes: 10,
    gabarito: Array(10).fill(0) // índices 0=A, 1=B, 2=C, 3=D, 4=E
  })

  // Formulário de Ajuste Manual de Moedas
  const [coinForm, setCoinForm] = useState({
    usuario_id: '',
    tipo: 'adicionar', // 'adicionar' ou 'remover'
    quantidade: 50,
    motivo: 'Bônus de dedicação nos simulados'
  })

  // Formulário de Nova Recompensa
  const [rewardForm, setRewardForm] = useState({
    titulo: 'Gift Card Steam R$ 50',
    descricao: 'Código digital válido para jogos e itens na Steam.',
    categoria: 'digital',
    custo_moedas: 500,
    imagem_url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=500&auto=format&fit=crop&q=60',
    estoque: 5
  })

  const loadAllData = useCallback(async () => {
    setLoading(true)
    try {
      if (tab === 'simulados') {
        const { data } = await supabase
          .from('simulados')
          .select('*, questoes(id, numero_questao, resposta_correta)')
          .order('created_at', { ascending: false })
        setSimulados(data || [])
      } else if (tab === 'usuarios') {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .order('criado_em', { ascending: false })
        setUsers(data || [])
      } else if (tab === 'recompensas') {
        const { data: rew } = await supabase
          .from('recompensas')
          .select('*')
          .order('created_at', { ascending: false })
        const { data: res } = await supabase
          .from('resgates')
          .select('*')
          .order('resgatado_em', { ascending: false })
        setRecompensas(rew || [])
        setResgates(res || [])
      } else if (tab === 'relatorios') {
        const { data } = await supabase
          .from('tentativas_simulado')
          .select('*, profiles(nome, email), simulados(titulo, materia, duracao_minutos)')
          .order('concluido_em', { ascending: false })
        setTentativas(data || [])
      } else if (tab === 'metas') {
        const { data } = await supabase
          .from('metas_mensais')
          .select('*')
          .limit(1)
          .single()
        if (data) setMetaMensal(data)
      }
    } catch (err) {
      console.error('Erro ao carregar dados admin:', err)
    } finally {
      setLoading(false)
    }
  }, [tab])

  useEffect(() => {
    if (profile?.role !== 'admin') {
      navigate('dashboard')
      return
    }
    loadAllData()
  }, [tab, profile?.role, navigate, loadAllData])

  // --------------------------------------------------------------------------
  // 1. GESTÃO DE SIMULADOS (CRIAÇÃO, EDIÇÃO E GABARITO OFICIAL)
  // --------------------------------------------------------------------------
  const openCreateSimulado = () => {
    setEditingSimuladoId(null)
    setSimForm({
      titulo: '',
      materia: 'Conhecimentos Gerais',
      descricao: '',
      duracao_minutos: 180,
      moedas_recompensa: 100,
      xp_recompensa: 300,
      dificuldade: 'Médio',
      pdf_url: '',
      pdf_nome: '',
      pdf_path: null,
      pdf_expira_em: null,
      total_questoes: 10,
      gabarito: Array(10).fill(0)
    })
    setShowBatchInput(false)
    setBatchGabaritoInput('')
    setShowOcrInput(false)
    setOcrImageFile(null)
    setOcrImagePreview(null)
    setOcrResult(null)
    setPdfFile(null)
    setShowSimuladoModal(true)
  }

  const openEditSimulado = async (sim) => {
    try {
      setLoading(true)
      const { data: qs, error } = await supabase
        .from('questoes')
        .select('*')
        .eq('simulado_id', sim.id)
        .order('numero_questao', { ascending: true })

      if (error) throw error

      const count = (qs && qs.length > 0) ? qs.length : (sim.total_questoes || 10)
      const loadedGabarito = Array(count).fill(0).map((_, i) => {
        if (qs && qs[i] && qs[i].resposta_correta !== undefined) {
          return qs[i].resposta_correta
        }
        return 0
      })

      setEditingSimuladoId(sim.id)
      setSimForm({
        titulo: sim.titulo || '',
        materia: sim.materia || 'Conhecimentos Gerais',
        descricao: sim.descricao || '',
        duracao_minutos: sim.duracao_minutos || 180,
        moedas_recompensa: sim.moedas_recompensa || 100,
        xp_recompensa: sim.xp_recompensa || 300,
        dificuldade: sim.dificuldade || 'Médio',
        pdf_url: sim.pdf_url || '',
        pdf_nome: sim.pdf_nome || '',
        pdf_path: sim.pdf_path || null,
        pdf_expira_em: sim.pdf_expira_em || null,
        total_questoes: count,
        gabarito: loadedGabarito
      })
      setShowBatchInput(false)
      setBatchGabaritoInput('')
      setShowOcrInput(false)
      setOcrImageFile(null)
      setOcrImagePreview(null)
      setOcrResult(null)
      setPdfFile(null)
      setShowSimuladoModal(true)
    } catch (err) {
      console.error('Erro ao carregar simulado para edição:', err)
      alert('Erro ao carregar simulado: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const openViewGabarito = async (sim) => {
    try {
      let qs = sim.questoes
      if (!qs || qs.length === 0) {
        const { data } = await supabase
          .from('questoes')
          .select('*')
          .eq('simulado_id', sim.id)
          .order('numero_questao', { ascending: true })
        qs = data || []
      }
      setViewGabaritoSimulado({ sim, questoes: qs })
    } catch (err) {
      console.error('Erro ao abrir gabarito:', err)
    }
  }

  const handlePdfUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (file.size > 50 * 1024 * 1024) {
      alert('O PDF passa de 50 MB, que é o limite do plano gratuito do Supabase.')
      e.target.value = ''
      return
    }

    // O arquivo só é enviado ao Storage quando o simulado for salvo
    setPdfFile(file)
    setSimForm(prev => ({ ...prev, pdf_nome: file.name }))
  }

  const handleTotalQuestoesChange = (count) => {
    const num = Math.max(1, Math.min(100, parseInt(count) || 1))
    const newGabarito = Array(num).fill(0).map((_, i) => simForm.gabarito[i] ?? 0)
    setSimForm(prev => ({
      ...prev,
      total_questoes: num,
      gabarito: newGabarito
    }))
  }

  const setQuestionGabarito = (qIndex, optionIndex) => {
    const updated = [...simForm.gabarito]
    updated[qIndex] = optionIndex
    setSimForm(prev => ({ ...prev, gabarito: updated }))
  }

  // Preenchimento rápido em massa (Ex: "A B C D E" ou "1:A 2:C" ou "ACBACD")
  const handleApplyBatchGabarito = () => {
    if (!batchGabaritoInput.trim()) return
    const matches = batchGabaritoInput.toUpperCase().match(/[A-E]/g)
    if (!matches || matches.length === 0) {
      alert('Nenhuma letra de alternativa válida (A, B, C, D ou E) identificada no texto.')
      return
    }

    const newCount = matches.length
    const newGabarito = matches.map(l => l.charCodeAt(0) - 65)
    setSimForm(prev => ({
      ...prev,
      total_questoes: newCount,
      gabarito: newGabarito
    }))
    setBatchGabaritoInput('')
    setShowBatchInput(false)
  }

  // Tratamento de Leitura Óptica de Gabarito (OCR)
  const handleOcrFileSelect = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setOcrImageFile(file)
    const reader = new FileReader()
    reader.onload = (ev) => {
      setOcrImagePreview(ev.target.result)
    }
    reader.readAsDataURL(file)
    setOcrResult(null)
  }

  const handleRunOcr = async () => {
    if (!ocrImageFile && !ocrImagePreview) {
      alert('Selecione uma imagem ou foto do gabarito primeiro.')
      return
    }
    setOcrLoading(true)
    setOcrResult(null)
    try {
      const res = await processGabaritoImage(ocrImageFile || ocrImagePreview, (prog) => {
        setOcrProgress(prog)
      })
      if (res.success && res.gabarito?.length > 0) {
        setOcrResult(res)
      } else {
        alert(res.error || 'Nenhuma alternativa identificada no OCR. Certifique-se de que a imagem tenha boa iluminação e nitidez.')
      }
    } catch (err) {
      console.error('Erro no OCR:', err)
      alert('Erro inesperado durante a leitura óptica: ' + (err.message || ''))
    } finally {
      setOcrLoading(false)
    }
  }

  const handleApplyOcrGabarito = () => {
    if (!ocrResult || !ocrResult.gabarito?.length) return
    setSimForm(prev => ({
      ...prev,
      total_questoes: ocrResult.gabarito.length,
      gabarito: ocrResult.gabarito
    }))
    setShowOcrInput(false)
    alert(`Sucesso! Gabarito oficial de ${ocrResult.gabarito.length} questões preenchido automaticamente via OCR.`)
  }

  const handleSaveSimulado = async () => {
    if (!simForm.titulo.trim()) {
      alert('Por favor, informe o título do simulado.')
      return
    }

    try {
      setLoading(true)
      let savedSimId = editingSimuladoId

      // Se um PDF novo foi escolhido, envia ao Storage (vale por 3 dias)
      let pdfFields = {}
      if (pdfFile) {
        pdfFields = { ...(await uploadPdfProva(pdfFile)), pdf_nome: pdfFile.name }
      }
      const pdfAntigoPath = pdfFile ? simForm.pdf_path : null

      if (editingSimuladoId) {
        // Atualiza simulado existente
        const { error: updateErr } = await supabase
          .from('simulados')
          .update({
            titulo: simForm.titulo,
            materia: simForm.materia,
            descricao: simForm.descricao,
            duracao_minutos: simForm.duracao_minutos,
            moedas_recompensa: simForm.moedas_recompensa,
            xp_recompensa: simForm.xp_recompensa,
            dificuldade: simForm.dificuldade,
            total_questoes: simForm.total_questoes,
            ...pdfFields,
          })
          .eq('id', editingSimuladoId)

        if (updateErr) throw updateErr

        // PDF substituído: apaga o arquivo antigo do Storage
        if (pdfAntigoPath) await removerPdfProva(pdfAntigoPath)

        // Remove questões antigas e reinsere atualizadas com novo gabarito oficial
        await supabase.from('questoes').delete().eq('simulado_id', editingSimuladoId)
      } else {
        // Cria novo simulado
        const { data: newSim, error: simErr } = await supabase
          .from('simulados')
          .insert({
            titulo: simForm.titulo,
            materia: simForm.materia,
            descricao: simForm.descricao,
            duracao_minutos: simForm.duracao_minutos,
            moedas_recompensa: simForm.moedas_recompensa,
            xp_recompensa: simForm.xp_recompensa,
            dificuldade: simForm.dificuldade,
            total_questoes: simForm.total_questoes,
            ...pdfFields,
          })
          .select()
          .single()

        if (simErr) throw simErr
        savedSimId = newSim.id
      }

      // Cria as questões vinculadas com o gabarito oficial
      const questoesPayload = simForm.gabarito.map((respostaCorreta, idx) => ({
        simulado_id: savedSimId,
        numero_questao: idx + 1,
        enunciado: `Questão ${idx + 1} do simulado ${simForm.titulo}. Marque a alternativa correta conforme o caderno de prova em PDF.`,
        opcoes: ['A', 'B', 'C', 'D', 'E'],
        resposta_correta: respostaCorreta,
        peso: 1.0
      }))

      const { error: qsErr } = await supabase
        .from('questoes')
        .insert(questoesPayload)

      if (qsErr) throw qsErr

      setShowSimuladoModal(false)
      setEditingSimuladoId(null)
      setPdfFile(null)
      await loadAllData()
      alert(editingSimuladoId ? 'Simulado e gabarito oficial atualizados com sucesso!' : 'Simulado e gabarito oficial cadastrados com sucesso!')
    } catch (err) {
      console.error('Erro ao salvar simulado:', err)
      alert('Erro ao salvar simulado: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteSimulado = async (id) => {
    const ok = await pedirConfirmacao(
      'Excluir simulado',
      'Deseja realmente excluir este simulado e todas as suas questões?',
      'Excluir'
    )
    if (!ok) return
    try {
      const pdfPath = simulados.find(s => s.id === id)?.pdf_path
      await supabase.from('simulados').delete().eq('id', id)
      await removerPdfProva(pdfPath)
      loadAllData()
    } catch (err) {
      console.error(err)
    }
  }

  // --------------------------------------------------------------------------
  // 2. CONTROLE MANUAL DE SALDO DE MOEDAS (+ / -)
  // --------------------------------------------------------------------------
  const handleAdjustCoins = async () => {
    if (!coinForm.usuario_id) {
      alert('Selecione um usuário para ajustar o saldo.')
      return
    }
    const delta = coinForm.tipo === 'adicionar' 
      ? Math.abs(parseInt(coinForm.quantidade) || 0)
      : -Math.abs(parseInt(coinForm.quantidade) || 0)

    try {
      setLoading(true)
      await adjustUserCoins({
        userId: coinForm.usuario_id,
        deltaCoins: delta,
        reason: coinForm.motivo,
        adminName: profile?.nome || 'Admin'
      })

      setShowCoinModal(false)
      await loadAllData()
      await refreshProfile()
      alert(`Saldo ajustado com sucesso (${delta > 0 ? '+' : ''}${delta} moedas)!`)
    } catch (err) {
      alert('Erro ao ajustar moedas: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  // --------------------------------------------------------------------------
  // 2.1 CADASTRO E REMOÇÃO DE USUÁRIOS PELO ADMINISTRADOR
  // --------------------------------------------------------------------------
  const handleSaveNewUser = async (e) => {
    e?.preventDefault()
    const darAcesso = Boolean(newUserForm.perfil_id)
    if (!darAcesso && !newUserForm.nome.trim()) {
      alert('Informe o nome do usuário.')
      return
    }
    const email = newUserForm.email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      alert('Informe um e-mail válido. Ele será usado para entrar e para recuperar a senha.')
      return
    }
    if ((newUserForm.senha || '').length < 8) {
      alert('A senha precisa ter pelo menos 8 caracteres.')
      return
    }

    try {
      setLoading(true)
      const res = await gerenciarUsuarios({
        acao: 'criar',
        email,
        senha: newUserForm.senha,
        ...(darAcesso
          ? { perfil_id: newUserForm.perfil_id }
          : {
              nome: newUserForm.nome.trim(),
              role: newUserForm.role,
              moedas: newUserForm.moedas,
              xp: newUserForm.xp,
              nivel: newUserForm.nivel,
              ofensiva: newUserForm.ofensiva,
            }),
      })

      alert(darAcesso
        ? `Acesso liberado para "${res.perfil?.nome}" com o e-mail ${email}.`
        : `Conta de "${res.perfil?.nome}" (${email}) criada com sucesso!`)
      setShowCreateUserModal(false)
      setNewUserForm({
        nome: '',
        email: '',
        senha: '',
        perfil_id: null,
        role: 'estudante',
        moedas: 100,
        nivel: 1,
        xp: 0,
        ofensiva: 1
      })
      await loadAllData()
    } catch (err) {
      console.error('Erro ao criar usuário:', err)
      alert('Erro ao criar usuário: ' + (err.message || String(err)))
    } finally {
      setLoading(false)
    }
  }

  // Abre o formulário para dar login a um perfil antigo (criado antes das senhas)
  const abrirCriarAcesso = (u) => {
    setNewUserForm({
      nome: u.nome || '',
      email: u.email && !u.email.endsWith('@concurseiro.pro') ? u.email : '',
      senha: '',
      perfil_id: u.id,
      role: u.role,
      moedas: u.moedas,
      nivel: u.nivel,
      xp: u.xp,
      ofensiva: u.ofensiva
    })
    setShowCreateUserModal(true)
  }

  const handleDefinirSenha = async (u) => {
    const senha = await pedirSenha('Nova senha', `Digite a nova senha de "${u.nome}" (mínimo 8 caracteres).`)
    if (!senha) return
    try {
      setLoading(true)
      await gerenciarUsuarios({ acao: 'definir_senha', perfil_id: u.id, senha })
      await avisar('Senha alterada', `Senha de "${u.nome}" alterada. Passe a nova senha para a pessoa.`)
    } catch (err) {
      await avisar('Erro', 'Erro ao alterar a senha: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteUser = async (userToDelete) => {
    if (userToDelete.id === profile?.id) {
      await avisar('Não permitido', 'Você não pode remover a sua própria conta de administrador em uso!')
      return
    }

    const confirmMsg = `Deseja realmente excluir permanentemente a conta de "${userToDelete.nome}"${userToDelete.email ? ` (${userToDelete.email})` : ''}?\n\nEsta ação excluirá o login, o histórico de tentativas, notas e saldo de moedas deste usuário. Não dá para desfazer.`
    if (!(await pedirConfirmacao('Excluir usuário', confirmMsg, 'Excluir'))) return

    try {
      setLoading(true)
      await gerenciarUsuarios({ acao: 'excluir', perfil_id: userToDelete.id })
      await loadAllData()
      await avisar('Usuário removido', `Usuário "${userToDelete.nome}" removido com sucesso!`)
    } catch (err) {
      console.error('Erro ao remover usuário:', err)
      await avisar('Erro', 'Erro ao remover usuário: ' + (err.message || String(err)))
    } finally {
      setLoading(false)
    }
  }

  // --------------------------------------------------------------------------
  // 3. LIBERAÇÃO DE NOVA TENTATIVA PARA O ALUNO
  // --------------------------------------------------------------------------
  const handleAllowRetake = async (attemptId, studentName) => {
    const ok = await pedirConfirmacao(
      'Liberar nova tentativa',
      `Deseja liberar uma nova tentativa para o aluno ${studentName}?`,
      'Liberar',
      false
    )
    if (!ok) return
    try {
      await supabase
        .from('tentativas_simulado')
        .update({ permitir_refazer: true })
        .eq('id', attemptId)

      alert('Nova tentativa liberada com sucesso!')
      loadAllData()
    } catch (err) {
      console.error(err)
    }
  }

  // --------------------------------------------------------------------------
  // 4. VISUALIZAÇÃO DE RELATÓRIO DETALHADO POR QUESTÃO E TEMPO EXATO
  // --------------------------------------------------------------------------
  const handleViewAttemptReport = async (attempt) => {
    setSelectedAttemptReport(attempt)
    try {
      const { data } = await supabase
        .from('respostas_tentativa')
        .select('*, questoes(numero_questao, resposta_correta, enunciado)')
        .eq('tentativa_id', attempt.id)
        .order('numero_questao', { ascending: true })
      setAttemptAnswers(data || [])
    } catch (err) {
      console.error('Erro ao buscar respostas da tentativa:', err)
    }
  }

  // --------------------------------------------------------------------------
  // 5. GESTÃO DE RECOMPENSAS E RESGATES
  // --------------------------------------------------------------------------
  const handleSaveReward = async () => {
    try {
      await supabase.from('recompensas').insert({
        titulo: rewardForm.titulo,
        descricao: rewardForm.descricao,
        categoria: rewardForm.categoria,
        custo_moedas: parseInt(rewardForm.custo_moedas) || 100,
        imagem_url: rewardForm.imagem_url,
        estoque: parseInt(rewardForm.estoque) || 1,
        ativo: true
      })
      setShowRewardModal(false)
      loadAllData()
    } catch (err) {
      alert('Erro ao criar recompensa: ' + err.message)
    }
  }

  const handleUpdateResgate = async (id, status) => {
    try {
      await supabase.from('resgates').update({
        status,
        processado_por: profile.nome,
        processado_em: new Date().toISOString()
      }).eq('id', id)
      loadAllData()
    } catch (err) {
      console.error(err)
    }
  }

  // --------------------------------------------------------------------------
  // 6. GESTÃO DE METAS MENSAIS E BARRA DE XP
  // --------------------------------------------------------------------------
  const handleSaveMetas = async () => {
    try {
      await supabase.from('metas_mensais').upsert({
        mes_ano: '2026-10',
        titulo: metaMensal.titulo,
        meta_simulados: parseInt(metaMensal.meta_simulados) || 12,
        meta_xp: parseInt(metaMensal.meta_xp) || 2500,
        recompensa_moedas: parseInt(metaMensal.recompensa_moedas) || 150,
      }, { onConflict: 'mes_ano' })
      alert('Metas mensais salvas!')
    } catch (err) {
      alert('Erro ao salvar metas: ' + err.message)
    }
  }

  const tabs = [
    { key: 'simulados', label: 'Simulados & Gabarito', icon: FileText },
    { key: 'relatorios', label: 'Métricas & Antifraude', icon: BarChart3 },
    { key: 'usuarios', label: 'Usuários & Saldo', icon: Users },
    { key: 'recompensas', label: 'Loja & Resgates', icon: Gift },
    { key: 'metas', label: 'Metas & XP Mensal', icon: Calendar },
  ]

  const formatSeconds = (s) => {
    if (!s) return '0s'
    const m = Math.floor(s / 60)
    const sec = s % 60
    return m > 0 ? `${m}m ${sec}s` : `${sec}s`
  }

  return (
    <div className="space-y-6 pb-16 animate-in fade-in">
      {/* CABEÇALHO DO PAINEL ADMIN */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-rose-500/10 border border-rose-500/20 rounded-full text-rose-400 text-xs font-bold mb-1">
            <span>🛡️ Acesso Exclusivo: Proprietário / Admin</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">Painel de Administração</h1>
          <p className="text-sm text-slate-400">Controle completo de provas, gabaritos, moedas, métricas e gamificação</p>
        </div>

        {tab === 'simulados' && (
          <button
            onClick={openCreateSimulado}
            className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold rounded-xl text-sm transition-all shadow-lg shadow-cyan-500/20"
          >
            <Plus className="w-4 h-4" />
            <span>Cadastrar Simulado (PDF + Gabarito)</span>
          </button>
        )}

        {tab === 'usuarios' && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => {
                setNewUserForm({
                  nome: '',
                  email: '',
                  senha: '',
                  perfil_id: null,
                  role: 'estudante',
                  moedas: 100,
                  nivel: 1,
                  xp: 0,
                  ofensiva: 1
                })
                setShowCreateUserModal(true)
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-bold rounded-xl text-sm transition-all shadow-lg shadow-emerald-500/20"
            >
              <UserPlus className="w-4 h-4" />
              <span>Criar Novo Usuário</span>
            </button>

            <button
              onClick={() => {
                if (users.length > 0) {
                  setCoinForm(prev => ({ ...prev, usuario_id: users[0].id }))
                }
                setShowCoinModal(true)
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-yellow-500 hover:bg-yellow-400 text-slate-950 font-bold rounded-xl text-sm transition-all shadow-lg"
            >
              <Coins className="w-4 h-4" />
              <span>Ajustar Saldo de Moedas (+ / -)</span>
            </button>
          </div>
        )}

        {tab === 'recompensas' && (
          <button
            onClick={() => setShowRewardModal(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-purple-500 hover:bg-purple-400 text-white font-bold rounded-xl text-sm transition-all shadow-lg"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Recompensa</span>
          </button>
        )}
      </div>

      {/* ABAS DE NAVEGAÇÃO DO ADMIN */}
      <div className="flex gap-2 bg-slate-900/80 p-1.5 rounded-2xl border border-slate-800 overflow-x-auto">
        {tabs.map(t => {
          const Icon = t.icon
          const isActive = tab === t.key
          return (
            <button
              key={t.key}
              onClick={() => {
                setTab(t.key)
                setSelectedAttemptReport(null)
              }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 border border-cyan-500/40 text-cyan-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          )
        })}
      </div>

      {/* CONTEÚDO DA ABA */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 gap-3">
          <div className="w-12 h-12 border-4 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
          <p className="text-cyan-400 text-sm">Carregando painel...</p>
        </div>
      ) : (
        <>
          {/* 1. ABA DE SIMULADOS */}
          {tab === 'simulados' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {simulados.map(sim => (
                  <div key={sim.id} className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between hover:border-slate-700 transition-all">
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <span className="text-xs px-2.5 py-1 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-semibold">
                          {sim.materia}
                        </span>
                        <span className="text-xs text-slate-400 font-mono flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> {sim.duracao_minutos || 180} min
                        </span>
                      </div>
                      <h3 className="font-bold text-white text-base leading-snug mb-2">{sim.titulo}</h3>
                      <p className="text-xs text-slate-400 line-clamp-2 mb-4">{sim.descricao || 'Simulado completo com cartão resposta.'}</p>
                      
                      <div className="bg-slate-950/60 rounded-xl p-3 border border-slate-800/80 space-y-1.5 text-xs text-slate-300 mb-4">
                        <div className="flex justify-between">
                          <span>Total de Questões:</span>
                          <span className="font-bold text-white">{sim.total_questoes || sim.questoes?.length || 0}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Recompensa Base:</span>
                          <span className="font-bold text-yellow-400">🪙 {sim.moedas_recompensa || 100} • ⚡ {sim.xp_recompensa || 300} XP</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Arquivo da Prova:</span>
                          <span className="font-semibold text-cyan-300 truncate max-w-[140px]">
                            {sim.pdf_nome || (sim.pdf_url ? 'PDF Anexado' : 'Sem PDF')}
                          </span>
                        </div>
                        {textoValidadePdf(sim) && (
                          <div className="flex justify-between">
                            <span>Validade do PDF:</span>
                            <span className={`font-semibold ${textoValidadePdf(sim) === 'expirado' ? 'text-rose-400' : 'text-amber-300'}`}>
                              {textoValidadePdf(sim) === 'expirado' ? 'PDF expirado e apagado' : textoValidadePdf(sim)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleDeleteSimulado(sim.id)}
                          className="p-2 text-rose-400 hover:bg-rose-500/10 rounded-xl text-xs transition-colors"
                          title="Excluir Simulado"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openEditSimulado(sim)}
                          className="p-2 text-cyan-400 hover:bg-cyan-500/10 rounded-xl text-xs transition-colors"
                          title="Editar Simulado e Gabarito"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => openViewGabarito(sim)}
                          className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl transition-all"
                          title="Visualizar gabarito oficial cadastrado"
                        >
                          Gabarito
                        </button>
                        <button
                          onClick={() => navigate('exam', { simuladoId: sim.id })}
                          className="px-3 py-1.5 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-xs font-semibold rounded-xl transition-all"
                        >
                          Testar
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {simulados.length === 0 && (
                <div className="text-center py-16 bg-slate-900/40 border border-slate-800 rounded-2xl p-8">
                  <FileText className="w-12 h-12 text-slate-600 mx-auto mb-2" />
                  <p className="text-slate-400 text-sm">Nenhum simulado cadastrado ainda.</p>
                </div>
              )}
            </div>
          )}

          {/* 2. ABA DE MÉTRICAS E RELATÓRIOS ANTIFRAUDE */}
          {tab === 'relatorios' && (
            <div className="space-y-6">
              {/* Relatório individual se selecionado */}
              {selectedAttemptReport ? (
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 space-y-6">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                    <div>
                      <button
                        onClick={() => setSelectedAttemptReport(null)}
                        className="text-xs text-cyan-400 hover:underline mb-1 block"
                      >
                        ← Voltar para todos os relatórios
                      </button>
                      <h2 className="text-xl font-bold text-white">
                        Relatório: {selectedAttemptReport.profiles?.nome} - {selectedAttemptReport.simulados?.titulo}
                      </h2>
                      <p className="text-xs text-slate-400">
                        Concluído em: {new Date(selectedAttemptReport.concluido_em).toLocaleString('pt-BR')}
                      </p>
                    </div>

                    <button
                      onClick={() => handleAllowRetake(selectedAttemptReport.id, selectedAttemptReport.profiles?.nome)}
                      className="px-4 py-2 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold text-xs rounded-xl hover:bg-emerald-500/25 transition-all"
                    >
                      Liberar Nova Tentativa para o Aluno
                    </button>
                  </div>

                  {/* Resumo da auditoria antifraude */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl text-center">
                      <div className="text-xs text-slate-400 mb-1">Aproveitamento</div>
                      <div className="text-2xl font-black text-emerald-400">
                        {Math.round((selectedAttemptReport.acertos / (selectedAttemptReport.total_questoes || 1)) * 100)}%
                      </div>
                      <div className="text-[11px] text-slate-500">{selectedAttemptReport.acertos} de {selectedAttemptReport.total_questoes} corretas</div>
                    </div>

                    <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl text-center">
                      <div className="text-xs text-slate-400 mb-1">Tempo Total da Prova</div>
                      <div className="text-2xl font-black text-cyan-400">
                        {formatSeconds(selectedAttemptReport.tempo_gasto_segundos)}
                      </div>
                      <div className="text-[11px] text-slate-500">Média {formatSeconds(Math.round(selectedAttemptReport.tempo_gasto_segundos / (selectedAttemptReport.total_questoes || 1)))}/questão</div>
                    </div>

                    <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl text-center">
                      <div className="text-xs text-slate-400 mb-1">Trocas de Aba (Blur)</div>
                      <div className={`text-2xl font-black ${selectedAttemptReport.trocas_de_aba > 3 ? 'text-rose-400' : 'text-slate-200'}`}>
                        {selectedAttemptReport.trocas_de_aba || 0}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {selectedAttemptReport.trocas_de_aba > 5 ? '⚠️ Suspeita Alta' : selectedAttemptReport.trocas_de_aba > 2 ? '⚠️ Alerta Moderado' : '✅ Comportamento Focado'}
                      </div>
                    </div>

                    <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl text-center">
                      <div className="text-xs text-slate-400 mb-1">Moedas & XP Concedidos</div>
                      <div className="text-xl font-black text-yellow-400">
                        🪙 {selectedAttemptReport.moedas_ganhas || 0}
                      </div>
                      <div className="text-[11px] text-cyan-400">+{selectedAttemptReport.xp_ganho || 0} XP</div>
                    </div>
                  </div>

                  {/* Tabela com tempo exato por questão calculado pelo JS */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-white flex items-center justify-between">
                      <span>Métricas Detalhadas Questão por Questão</span>
                      <span className="text-xs font-normal text-slate-400">Registrado via JS no momento da marcação/troca</span>
                    </h3>

                    <div className="overflow-x-auto rounded-xl border border-slate-800">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-950/80 text-xs text-slate-400 border-b border-slate-800 uppercase">
                          <tr>
                            <th className="py-3 px-4">Questão</th>
                            <th className="py-3 px-4">Aluno</th>
                            <th className="py-3 px-4">Gabarito</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4">Tempo Exato Gasto</th>
                            <th className="py-3 px-4">Auditoria Antifraude</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {attemptAnswers.map((ans, idx) => {
                            const qNum = ans.numero_questao || (idx + 1)
                            const marked = ans.alternativa_selecionada !== null && ans.alternativa_selecionada !== undefined
                              ? String.fromCharCode(65 + ans.alternativa_selecionada)
                              : '-'
                            const correct = ans.questoes?.resposta_correta !== undefined
                              ? String.fromCharCode(65 + ans.questoes.resposta_correta)
                              : '?'
                            const isTooFast = (ans.tempo_gasto_segundos || 0) < 15 && ans.correta

                            return (
                              <tr key={ans.id || idx} className="hover:bg-slate-800/30">
                                <td className="py-3 px-4 font-bold text-white">Questão {qNum}</td>
                                <td className="py-3 px-4 font-mono font-bold text-cyan-300">{marked}</td>
                                <td className="py-3 px-4 font-mono font-bold text-slate-300">{correct}</td>
                                <td className="py-3 px-4">
                                  {ans.correta ? (
                                    <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                                      Correta
                                    </span>
                                  ) : (
                                    <span className="text-xs font-bold text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-md">
                                      Incorreta
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-mono text-xs text-slate-200">
                                  {formatSeconds(ans.tempo_gasto_segundos)}
                                </td>
                                <td className="py-3 px-4 text-xs">
                                  {isTooFast ? (
                                    <span className="text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 w-max">
                                      <ShieldAlert className="w-3.5 h-3.5" /> Chute Rápido (&lt;15s) - Penalizado
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">Normal</span>
                                  )}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ) : (
                // Lista de tentativas
                <div className="bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="font-bold text-white text-sm">Histórico de Simulados Realizados</h3>
                    <span className="text-xs text-slate-400">{tentativas.length} tentativas registradas</span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-950/80 text-xs text-slate-400 border-b border-slate-800 uppercase">
                        <tr>
                          <th className="py-3 px-4">Aluno</th>
                          <th className="py-3 px-4">Simulado</th>
                          <th className="py-3 px-4">Acertos</th>
                          <th className="py-3 px-4">Tempo</th>
                          <th className="py-3 px-4">Trocas Aba</th>
                          <th className="py-3 px-4">Moedas</th>
                          <th className="py-3 px-4">Data</th>
                          <th className="py-3 px-4 text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {tentativas.map(t => {
                          const percent = Math.round((t.acertos / (t.total_questoes || 1)) * 100)
                          return (
                            <tr key={t.id} className="hover:bg-slate-800/30">
                              <td className="py-3 px-4 font-semibold text-white">{t.profiles?.nome || 'Estudante'}</td>
                              <td className="py-3 px-4 text-slate-300">{t.simulados?.titulo}</td>
                              <td className="py-3 px-4">
                                <span className="font-bold text-emerald-400">{t.acertos}/{t.total_questoes}</span>
                                <span className="text-xs text-slate-400 ml-1">({percent}%)</span>
                              </td>
                              <td className="py-3 px-4 text-xs font-mono text-slate-300">{formatSeconds(t.tempo_gasto_segundos)}</td>
                              <td className="py-3 px-4">
                                <span className={`text-xs px-2 py-0.5 rounded-full ${
                                  t.trocas_de_aba > 3 ? 'bg-rose-500/20 text-rose-300 font-bold' : 'text-slate-400'
                                }`}>
                                  {t.trocas_de_aba || 0}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-xs font-bold text-yellow-400">🪙 {t.moedas_ganhas || 0}</td>
                              <td className="py-3 px-4 text-xs text-slate-400">
                                {new Date(t.concluido_em).toLocaleDateString('pt-BR')}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  onClick={() => handleViewAttemptReport(t)}
                                  className="px-3 py-1 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 text-xs font-semibold rounded-lg border border-cyan-500/20 transition-all"
                                >
                                  Ver Detalhes
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {tentativas.length === 0 && (
                    <div className="text-center py-12 text-slate-400 text-sm">
                      Nenhum relatório de simulado disponível.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. ABA DE USUÁRIOS E CONTROLE MANUAL DE MOEDAS */}
          {tab === 'usuarios' && (
            <div className="space-y-4">
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-white text-sm">Usuários Cadastrados ({users.length})</h3>
                    <p className="text-xs text-slate-400">O sistema é otimizado para o proprietário e 2 a 3 alunos</p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-950/80 text-xs text-slate-400 border-b border-slate-800 uppercase">
                      <tr>
                        <th className="py-3 px-4">Nome / Email</th>
                        <th className="py-3 px-4">Função</th>
                        <th className="py-3 px-4">Saldo Moedas</th>
                        <th className="py-3 px-4">Nível / XP</th>
                        <th className="py-3 px-4">Ofensiva</th>
                        <th className="py-3 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {users.map(u => (
                        <tr key={u.id} className="hover:bg-slate-800/30">
                          <td className="py-3 px-4">
                            <div className="font-bold text-white">{u.nome}</div>
                            <div className="text-xs text-slate-500">{u.email}</div>
                            {!u.user_id && (
                              <div className="text-[10px] text-amber-400 font-semibold mt-0.5">⚠️ Sem login: não consegue entrar</div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`text-xs px-2.5 py-0.5 rounded-full ${
                              u.role === 'admin' ? 'bg-rose-500/20 text-rose-400 font-bold' : 'bg-slate-800 text-slate-300'
                            }`}>
                              {u.role === 'admin' ? 'Administrador' : 'Aluno'}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-extrabold text-yellow-400 text-base">🪙 {u.moedas || 0}</span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-purple-400 text-xs">Nível {u.nivel || 1}</div>
                            <div className="text-xs text-slate-400">{u.xp || 0} XP Total</div>
                          </td>
                          <td className="py-3 px-4 font-bold text-amber-400 text-xs">{u.ofensiva || 1} dias 🔥</td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => {
                                  setCoinForm({
                                    usuario_id: u.id,
                                    tipo: 'adicionar',
                                    quantidade: 50,
                                    motivo: 'Bônus do Administrador'
                                  })
                                  setShowCoinModal(true)
                                }}
                                className="px-3 py-1.5 bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-400 text-xs font-bold rounded-lg border border-yellow-500/20 transition-all"
                                title="Ajustar moedas deste usuário"
                              >
                                + / - Moedas
                              </button>

                              {u.user_id ? (
                                <button
                                  onClick={() => handleDefinirSenha(u)}
                                  className="px-3 py-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 text-xs font-bold rounded-lg border border-cyan-500/20 transition-all"
                                  title="Definir uma nova senha para este usuário"
                                >
                                  Nova senha
                                </button>
                              ) : (
                                <button
                                  onClick={() => abrirCriarAcesso(u)}
                                  className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-bold rounded-lg border border-emerald-500/20 transition-all"
                                  title="Criar e-mail e senha para este perfil"
                                >
                                  Criar acesso
                                </button>
                              )}

                              {u.id !== profile?.id ? (
                                <button
                                  onClick={() => handleDeleteUser(u)}
                                  className="p-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 rounded-lg border border-rose-500/20 transition-all"
                                  title={`Remover usuário ${u.nome}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-500 italic px-1">Você</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. ABA DE RECOMPENSAS E RESGATES */}
          {tab === 'recompensas' && (
            <div className="space-y-6">
              {/* Solicitações de Resgate */}
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5">
                <h3 className="font-bold text-white text-base mb-4 flex items-center justify-between">
                  <span>Solicitações de Resgate dos Alunos</span>
                  <span className="text-xs font-normal text-slate-400">{resgates.length} resgates</span>
                </h3>

                <div className="space-y-3">
                  {resgates.map(r => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-950/60 border border-slate-800/80 rounded-xl">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-slate-800 overflow-hidden flex items-center justify-center flex-shrink-0">
                          {r.recompensa_imagem ? (
                            <img src={r.recompensa_imagem} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Gift className="w-6 h-6 text-purple-400" />
                          )}
                        </div>
                        <div>
                          <div className="font-bold text-white text-sm">{r.recompensa_titulo}</div>
                          <div className="text-xs text-slate-400">
                            Aluno: <span className="text-cyan-300 font-semibold">{r.usuario_nome}</span> • 🪙 {r.custo_moedas} moedas • {new Date(r.resgatado_em).toLocaleDateString('pt-BR')}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {r.status === 'pending' ? (
                          <>
                            <button
                              onClick={() => handleUpdateResgate(r.id, 'approved')}
                              className="px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 font-bold text-xs rounded-lg transition-all"
                            >
                              Aprovar
                            </button>
                            <button
                              onClick={() => handleUpdateResgate(r.id, 'rejected')}
                              className="px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 font-bold text-xs rounded-lg transition-all"
                            >
                              Recusar
                            </button>
                          </>
                        ) : (
                          <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${
                            r.status === 'approved' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                          }`}>
                            {r.status === 'approved' ? 'Aprovado' : 'Recusado'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                  {resgates.length === 0 && <p className="text-slate-500 text-xs py-4 text-center">Nenhum resgate solicitado no momento.</p>}
                </div>
              </div>

              {/* Catálogo de Recompensas */}
              <div className="space-y-3">
                <h3 className="font-bold text-white text-base">Recompensas Cadastradas na Loja</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {recompensas.map(rew => (
                    <div key={rew.id} className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 flex gap-3 items-center">
                      <div className="w-16 h-16 rounded-xl bg-slate-800 overflow-hidden flex-shrink-0 flex items-center justify-center">
                        {rew.imagem_url ? (
                          <img src={rew.imagem_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <Gift className="w-8 h-8 text-yellow-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-white text-sm truncate">{rew.titulo}</div>
                        <div className="text-xs text-yellow-400 font-extrabold mt-0.5">🪙 {rew.custo_moedas} moedas</div>
                        <div className="text-[11px] text-slate-400 mt-1">Estoque: {rew.estoque} unidades</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 5. ABA DE METAS MENSAIS E BARRA DE XP */}
          {tab === 'metas' && (
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 max-w-2xl space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">Configuração de Metas e XP Mensal</h2>
                <p className="text-xs text-slate-400">
                  A barra de XP do mês é redefinida no 1º dia de cada mês, mantendo o histórico geral.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Título do Ciclo Mensal</label>
                  <input
                    type="text"
                    value={metaMensal.titulo || ''}
                    onChange={(e) => setMetaMensal({ ...metaMensal, titulo: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Meta de Simulados no Mês</label>
                    <input
                      type="number"
                      value={metaMensal.meta_simulados || 12}
                      onChange={(e) => setMetaMensal({ ...metaMensal, meta_simulados: parseInt(e.target.value) || 0 })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white font-mono"
                    />
                    <span className="text-[11px] text-slate-500 mt-1 block">Ex: 3 por semana = 12 simulados</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Meta de XP Mensal</label>
                    <input
                      type="number"
                      value={metaMensal.meta_xp || 2500}
                      onChange={(e) => setMetaMensal({ ...metaMensal, meta_xp: parseInt(e.target.value) || 0 })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white font-mono"
                    />
                    <span className="text-[11px] text-slate-500 mt-1 block">Para atingir a barra cheia</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Recompensa em Moedas ao Concluir a Meta</label>
                  <input
                    type="number"
                    value={metaMensal.recompensa_moedas || 150}
                    onChange={(e) => setMetaMensal({ ...metaMensal, recompensa_moedas: parseInt(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white font-mono"
                  />
                </div>

                <button
                  onClick={handleSaveMetas}
                  className="w-full py-3 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold rounded-xl text-sm transition-all shadow-lg"
                >
                  Salvar Configuração de Metas Mensais
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* MODAL DE CADASTRO / EDIÇÃO DE SIMULADO COM UPLOAD DE PDF E CARTÃO RESPOSTA GABARITO */}
      {showSimuladoModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-4xl w-full p-6 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-bold text-white">
                  {editingSimuladoId ? 'Editar Simulado & Gabarito Oficial' : 'Cadastrar Novo Simulado & Gabarito Oficial'}
                </h2>
                <p className="text-xs text-slate-400">
                  {editingSimuladoId ? 'Atualize as informações da prova e os acertos do gabarito oficial' : 'Anexe o caderno em PDF e configure o cartão resposta ao lado'}
                </p>
              </div>
              <button
                onClick={() => {
                  setShowSimuladoModal(false)
                  setEditingSimuladoId(null)
                }}
                className="p-2 text-slate-400 hover:text-white rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* COLUNA ESQUERDA: DADOS DA PROVA & UPLOAD DO PDF */}
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-cyan-400 uppercase tracking-wide">1. Informações da Prova</h3>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Título do Simulado</label>
                  <input
                    type="text"
                    value={simForm.titulo}
                    onChange={(e) => setSimForm({ ...simForm, titulo: e.target.value })}
                    placeholder="Ex: Simulado Geral - Direito Constitucional & Adm"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Matéria</label>
                    <input
                      type="text"
                      value={simForm.materia}
                      onChange={(e) => setSimForm({ ...simForm, materia: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Dificuldade</label>
                    <select
                      value={simForm.dificuldade}
                      onChange={(e) => setSimForm({ ...simForm, dificuldade: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-sm text-white"
                    >
                      <option value="Fácil">Fácil</option>
                      <option value="Médio">Médio</option>
                      <option value="Difícil">Difícil</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Tempo Limite (min)</label>
                    <input
                      type="number"
                      value={simForm.duracao_minutos}
                      onChange={(e) => setSimForm({ ...simForm, duracao_minutos: parseInt(e.target.value) || 180 })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-sm text-white font-mono"
                    />
                    <span className="text-[10px] text-slate-500">Padrão: 180 min</span>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Moedas Base</label>
                    <input
                      type="number"
                      value={simForm.moedas_recompensa}
                      onChange={(e) => setSimForm({ ...simForm, moedas_recompensa: parseInt(e.target.value) || 100 })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-sm text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">XP Base</label>
                    <input
                      type="number"
                      value={simForm.xp_recompensa}
                      onChange={(e) => setSimForm({ ...simForm, xp_recompensa: parseInt(e.target.value) || 300 })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-sm text-white font-mono"
                    />
                  </div>
                </div>

                {/* UPLOAD DO ARQUIVO PDF */}
                <div className="pt-2">
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Upload do Arquivo PDF (Prova)</label>
                  <div className="border-2 border-dashed border-slate-700 hover:border-cyan-500/50 rounded-2xl p-4 text-center cursor-pointer relative bg-slate-950/60 transition-all">
                    <input
                      type="file"
                      accept="application/pdf"
                      onChange={handlePdfUpload}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                    <Upload className="w-8 h-8 text-cyan-400 mx-auto mb-2" />
                    <p className="text-xs text-white font-semibold">
                      {simForm.pdf_nome ? `Arquivo selecionado: ${simForm.pdf_nome}` : 'Clique para selecionar o arquivo PDF da prova'}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1">O PDF será visualizado ao lado do cartão resposta e apagado automaticamente 3 dias após o envio</p>
                  </div>
                </div>
              </div>

              {/* COLUNA DIREITA: CARTÃO RESPOSTA & GABARITO OFICIAL */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-cyan-400 uppercase tracking-wide">2. Cartão Resposta / Gabarito</h3>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Qtd Questões:</span>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={simForm.total_questoes}
                      onChange={(e) => handleTotalQuestoesChange(e.target.value)}
                      className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-white text-center font-mono font-bold"
                    />
                  </div>
                </div>

                {/* BARRA DE PREENCHIMENTO RÁPIDO DO GABARITO EM MASSA */}
                <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                      <span>⚡ Preenchimento Rápido / Colar Gabarito</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBatchInput(prev => !prev)
                        if (!showBatchInput) setShowOcrInput(false)
                      }}
                      className="text-[11px] text-cyan-400 hover:underline font-semibold"
                    >
                      {showBatchInput ? 'Ocultar' : 'Colar texto com gabarito'}
                    </button>
                  </div>

                  {showBatchInput && (
                    <div className="space-y-2 pt-1 animate-in fade-in">
                      <p className="text-[11px] text-slate-400">
                        Cole as respostas (Ex: <code className="text-cyan-300 font-mono">A, B, C, D, E</code> ou <code className="text-cyan-300 font-mono">1:A 2:C 3:B</code> ou <code className="text-cyan-300 font-mono">ABCDE...</code>):
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={batchGabaritoInput}
                          onChange={(e) => setBatchGabaritoInput(e.target.value)}
                          placeholder="Cole o gabarito aqui..."
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleApplyBatchGabarito}
                          className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-lg transition-all"
                        >
                          Aplicar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* RECONHECIMENTO ÓPTICO DE GABARITO (OCR COM TESSERACT.JS) */}
                <div className="bg-slate-950/90 border border-indigo-500/30 rounded-xl p-3 space-y-2 shadow-lg shadow-indigo-950/30">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-indigo-400" />
                      <span>📷 Reconhecimento Óptico de Gabarito (OCR)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowOcrInput(prev => !prev)
                        if (!showOcrInput) setShowBatchInput(false)
                      }}
                      className="text-[11px] text-indigo-400 hover:underline font-semibold"
                    >
                      {showOcrInput ? 'Ocultar OCR' : 'Escanear Foto/Scan da Folha'}
                    </button>
                  </div>

                  {showOcrInput && (
                    <div className="space-y-3 pt-1 animate-in fade-in text-xs">
                      <p className="text-slate-400 text-[11px] leading-relaxed">
                        Envie uma foto ou digitalização da folha de gabarito oficial. O algoritmo lê os números das questões e alternativas (A, B, C, D, E) automaticamente:
                      </p>

                      <div className="flex flex-col sm:flex-row items-center gap-3">
                        <label className="flex-1 w-full flex items-center justify-center gap-2 p-2.5 bg-slate-900/80 hover:bg-slate-900 border border-indigo-500/30 border-dashed rounded-xl cursor-pointer text-indigo-300 transition-colors">
                          <Upload className="w-4 h-4 text-indigo-400" />
                          <span className="truncate">{ocrImageFile ? ocrImageFile.name : 'Selecionar imagem do gabarito (PNG, JPG)'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleOcrFileSelect}
                            className="hidden"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={handleRunOcr}
                          disabled={!ocrImageFile || ocrLoading}
                          className="w-full sm:w-auto px-4 py-2.5 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-all shadow-md flex items-center justify-center gap-2"
                        >
                          {ocrLoading ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>Processando...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>Escanear com IA</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Barra de progresso do OCR */}
                      {ocrLoading && (
                        <div className="p-3 bg-slate-900 border border-indigo-500/20 rounded-xl space-y-1.5 animate-in fade-in">
                          <div className="flex justify-between text-[11px] text-indigo-300">
                            <span>{ocrProgress.status || 'Processando imagem...'}</span>
                            <span className="font-mono">{Math.round((ocrProgress.progress || 0) * 100)}%</span>
                          </div>
                          <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-300"
                              style={{ width: `${Math.round((ocrProgress.progress || 0) * 100)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Resultado detectado */}
                      {ocrResult && (
                        <div className="p-3 bg-indigo-950/40 border border-indigo-500/40 rounded-xl space-y-2.5 animate-in fade-in">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5 text-emerald-400 font-bold text-xs">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{ocrResult.totalDetected} questões identificadas ({ocrResult.metodo === 'numerado' ? 'Numeração direta' : 'Sequencial'})</span>
                            </div>
                            <button
                              type="button"
                              onClick={handleApplyOcrGabarito}
                              className="px-3 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-lg text-xs shadow-md transition-all"
                            >
                              Aplicar ao Gabarito
                            </button>
                          </div>

                          <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1.5 p-2 bg-slate-950/80 rounded-lg border border-slate-800">
                            {ocrResult.detectedPairs?.map((pair, pIdx) => (
                              <span
                                key={pIdx}
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                                  pair.confiavel
                                    ? 'bg-indigo-900/60 text-indigo-200 border border-indigo-700/50'
                                    : 'bg-amber-900/60 text-amber-200 border border-amber-700/50'
                                }`}
                              >
                                {pair.numero}: <span className="text-white">{pair.letra}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* LISTAGEM QUESTÃO POR QUESTÃO */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 max-h-[360px] overflow-y-auto space-y-2 pr-2">
                  {simForm.gabarito.map((respCorreta, qIdx) => (
                    <div key={qIdx} className="flex items-center justify-between p-2 rounded-xl bg-slate-900/60 border border-slate-800/80 hover:border-slate-700/60 transition-colors">
                      <span className="text-xs font-bold text-slate-300 w-20">
                        Questão {String(qIdx + 1).padStart(2, '0')}
                      </span>
                      <div className="flex gap-1 sm:gap-1.5">
                        {['A', 'B', 'C', 'D', 'E'].map((letter, optIdx) => (
                          <button
                            key={letter}
                            type="button"
                            onClick={() => setQuestionGabarito(qIdx, optIdx)}
                            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg text-xs font-bold transition-all ${
                              respCorreta === optIdx
                                ? 'bg-cyan-400 text-slate-950 shadow-md shadow-cyan-500/30 scale-105'
                                : 'bg-slate-800/90 text-slate-400 hover:text-white hover:bg-slate-700/90'
                            }`}
                          >
                            {letter}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowSimuladoModal(false)
                  setEditingSimuladoId(null)
                }}
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-sm rounded-xl transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveSimulado}
                className="px-6 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-sm rounded-xl transition-all shadow-lg shadow-cyan-500/20 active:scale-95"
              >
                {editingSimuladoId ? 'Atualizar Simulado e Gabarito' : 'Salvar Simulado e Publicar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE VISUALIZAÇÃO DO GABARITO OFICIAL */}
      {viewGabaritoSimulado && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <span>📋 Gabarito Oficial Cadastrado</span>
                </h3>
                <p className="text-xs text-slate-400 truncate max-w-sm">
                  {viewGabaritoSimulado.sim?.titulo}
                </p>
              </div>
              <button
                onClick={() => setViewGabaritoSimulado(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="bg-slate-950/70 rounded-2xl p-4 border border-slate-800">
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5">
                {viewGabaritoSimulado.questoes?.map((q, idx) => {
                  const letter = q.resposta_correta !== undefined ? String.fromCharCode(65 + q.resposta_correta) : '-'
                  return (
                    <div 
                      key={q.id || idx}
                      className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-center flex flex-col items-center justify-center"
                    >
                      <span className="text-[10px] text-slate-400 font-semibold block">Q.{q.numero_questao || (idx + 1)}</span>
                      <span className="text-sm font-mono font-extrabold text-cyan-400 mt-0.5">{letter}</span>
                    </div>
                  )
                })}
              </div>
              {(!viewGabaritoSimulado.questoes || viewGabaritoSimulado.questoes.length === 0) && (
                <div className="text-center py-6 text-xs text-slate-400">
                  Nenhuma questão cadastrada para este simulado.
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setViewGabaritoSimulado(null)}
                className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl text-xs transition-all"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONTROLE MANUAL DE MOEDAS (+ / -) */}
      {showCoinModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center text-yellow-400">
                <Coins className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Controle Manual de Saldo</h3>
                <p className="text-xs text-slate-400">Adicionar ou remover moedas de qualquer usuário</p>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Selecionar Usuário</label>
                <select
                  value={coinForm.usuario_id}
                  onChange={(e) => setCoinForm({ ...coinForm, usuario_id: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white"
                >
                  {users.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.nome} ({u.email}) - Saldo atual: {u.moedas || 0} moedas
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Ação</label>
                  <select
                    value={coinForm.tipo}
                    onChange={(e) => setCoinForm({ ...coinForm, tipo: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white font-bold"
                  >
                    <option value="adicionar">➕ Adicionar (+)</option>
                    <option value="remover">➖ Remover (-)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Quantidade de Moedas</label>
                  <input
                    type="number"
                    min="1"
                    value={coinForm.quantidade}
                    onChange={(e) => setCoinForm({ ...coinForm, quantidade: parseInt(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Motivo / Justificativa</label>
                <input
                  type="text"
                  value={coinForm.motivo}
                  onChange={(e) => setCoinForm({ ...coinForm, motivo: e.target.value })}
                  placeholder="Ex: Bônus por disciplina, Correção, Penalidade"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 pt-3">
              <button
                onClick={() => setShowCoinModal(false)}
                className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl text-sm transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={handleAdjustCoins}
                className={`flex-1 py-2.5 font-bold rounded-xl text-sm transition-all shadow-lg ${
                  coinForm.tipo === 'adicionar'
                    ? 'bg-yellow-500 hover:bg-yellow-400 text-slate-950'
                    : 'bg-rose-500 hover:bg-rose-400 text-white'
                }`}
              >
                Confirmar {coinForm.tipo === 'adicionar' ? 'Adição' : 'Remoção'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CADASTRO DE RECOMPENSA (LOJA) */}
      {showRewardModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-white">Cadastrar Nova Recompensa</h3>
            
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Título da Recompensa</label>
                <input
                  type="text"
                  value={rewardForm.titulo}
                  onChange={(e) => setRewardForm({ ...rewardForm, titulo: e.target.value })}
                  placeholder="Ex: Gift Card Steam R$ 50"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Descrição</label>
                <textarea
                  value={rewardForm.descricao}
                  onChange={(e) => setRewardForm({ ...rewardForm, descricao: e.target.value })}
                  rows="2"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Custo em Moedas</label>
                  <input
                    type="number"
                    value={rewardForm.custo_moedas}
                    onChange={(e) => setRewardForm({ ...rewardForm, custo_moedas: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Estoque</label>
                  <input
                    type="number"
                    value={rewardForm.estoque}
                    onChange={(e) => setRewardForm({ ...rewardForm, estoque: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">URL da Imagem / Ícone</label>
                <input
                  type="text"
                  value={rewardForm.imagem_url}
                  onChange={(e) => setRewardForm({ ...rewardForm, imagem_url: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white text-xs font-mono"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 pt-3">
              <button
                onClick={() => setShowRewardModal(false)}
                className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl text-sm transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveReward}
                className="flex-1 py-2.5 bg-purple-500 hover:bg-purple-400 text-white font-bold rounded-xl text-sm transition-all shadow-lg"
              >
                Salvar Recompensa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CRIAÇÃO DE NOVO USUÁRIO */}
      {showCreateUserModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-5 animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-400 font-bold">
                <UserPlus className="w-5 h-5" />
                <span>{newUserForm.perfil_id ? `Criar Acesso para ${newUserForm.nome}` : 'Criar Nova Conta de Usuário'}</span>
              </div>
              <button
                onClick={() => setShowCreateUserModal(false)}
                className="text-slate-400 hover:text-white text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-400">
              {newUserForm.perfil_id
                ? 'Defina o e-mail e a senha que esta pessoa vai usar para entrar. Moedas, XP e histórico continuam os mesmos.'
                : 'Cadastre um novo aluno ou administrador. Passe o e-mail e a senha para a pessoa; ela pode trocar a senha depois em "Esqueci minha senha".'}
            </p>

            <div className="space-y-4">
              {!newUserForm.perfil_id && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nome Completo <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Ex: João da Silva"
                  value={newUserForm.nome}
                  onChange={(e) => setNewUserForm({ ...newUserForm, nome: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:border-emerald-500 outline-none"
                />
              </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  E-mail <span className="text-rose-400">*</span>
                </label>
                <input
                  type="email"
                  placeholder="Ex: joao@concurso.com"
                  value={newUserForm.email}
                  onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:border-emerald-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Senha inicial <span className="text-rose-400">*</span>
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Mínimo 8 caracteres"
                  value={newUserForm.senha}
                  onChange={(e) => setNewUserForm({ ...newUserForm, senha: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:border-emerald-500 outline-none"
                />
              </div>

              {!newUserForm.perfil_id && (<>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Função / Perfil</label>
                <select
                  value={newUserForm.role}
                  onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:border-emerald-500 outline-none"
                >
                  <option value="estudante">Estudante (Aluno)</option>
                  <option value="admin">Administrador (Controle Total)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Moedas Iniciais (🪙)</label>
                  <input
                    type="number"
                    min="0"
                    value={newUserForm.moedas}
                    onChange={(e) => setNewUserForm({ ...newUserForm, moedas: parseInt(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono text-sm focus:border-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">XP Inicial (⚡)</label>
                  <input
                    type="number"
                    min="0"
                    value={newUserForm.xp}
                    onChange={(e) => setNewUserForm({ ...newUserForm, xp: parseInt(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono text-sm focus:border-emerald-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Nível Inicial</label>
                  <input
                    type="number"
                    min="1"
                    value={newUserForm.nivel}
                    onChange={(e) => setNewUserForm({ ...newUserForm, nivel: parseInt(e.target.value) || 1 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono text-sm focus:border-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Ofensiva Inicial (dias 🔥)</label>
                  <input
                    type="number"
                    min="1"
                    value={newUserForm.ofensiva}
                    onChange={(e) => setNewUserForm({ ...newUserForm, ofensiva: parseInt(e.target.value) || 1 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono text-sm focus:border-emerald-500 outline-none"
                  />
                </div>
              </div>
              </>)}
            </div>

            <div className="flex items-center gap-3 pt-3">
              <button
                onClick={() => setShowCreateUserModal(false)}
                className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl text-sm transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveNewUser}
                className="flex-1 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-bold rounded-xl text-sm transition-all shadow-lg shadow-emerald-500/20"
              >
                {newUserForm.perfil_id ? 'Liberar Acesso' : 'Criar Usuário'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* JANELA DE CONFIRMAÇÃO / SENHA / AVISO (substitui confirm, prompt e alert) */}
      {dialogo && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dialogo-titulo"
        >
          <form
            className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (dialogo.tipo === 'senha') {
                if (dialogoSenha.length >= 8) fecharDialogo(dialogoSenha)
              } else {
                fecharDialogo(true)
              }
            }}
          >
            <h3 id="dialogo-titulo" className="text-base font-bold text-white">{dialogo.titulo}</h3>
            <p className="text-sm text-slate-300 whitespace-pre-line">{dialogo.mensagem}</p>

            {dialogo.tipo === 'senha' && (
              <div className="space-y-1">
                <input
                  type="password"
                  autoFocus
                  autoComplete="new-password"
                  value={dialogoSenha}
                  onChange={(e) => setDialogoSenha(e.target.value)}
                  placeholder="Nova senha"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
                />
                {dialogoSenha.length > 0 && dialogoSenha.length < 8 && (
                  <p className="text-xs text-amber-400">Faltam {8 - dialogoSenha.length} caracteres.</p>
                )}
              </div>
            )}

            <div className="flex gap-3 pt-2">
              {dialogo.tipo !== 'aviso' && (
                <button
                  type="button"
                  onClick={() => fecharDialogo(dialogo.tipo === 'senha' ? null : false)}
                  className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl text-sm transition-all"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                autoFocus={dialogo.tipo !== 'senha'}
                disabled={dialogo.tipo === 'senha' && dialogoSenha.length < 8}
                className={`flex-1 py-2.5 font-bold rounded-xl text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                  dialogo.perigo
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950'
                }`}
              >
                {dialogo.textoBotao}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
