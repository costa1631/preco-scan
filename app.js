// ---------- Banco de dados local (IndexedDB) ----------
const DB_NOME = 'soma_compra_db';
const DB_VERSAO = 1;
let db;

function abrirBanco() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NOME, DB_VERSAO);
    req.onupgradeneeded = (ev) => {
      const banco = ev.target.result;
      if (!banco.objectStoreNames.contains('produtos')) {
        banco.createObjectStore('produtos', { keyPath: 'codigoBarras' });
      }
      if (!banco.objectStoreNames.contains('compras')) {
        const compras = banco.createObjectStore('compras', { keyPath: 'id', autoIncrement: true });
        compras.createIndex('data', 'data');
      }
    };
    req.onsuccess = (ev) => { resolve(ev.target.result); };
    req.onerror = (ev) => { reject(ev.target.error); };
  });
}

function getProduto(codigoBarras) {
  return new Promise((resolve) => {
    const tx = db.transaction('produtos', 'readonly');
    const req = tx.objectStore('produtos').get(codigoBarras);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

function salvarProduto(produto) {
  return new Promise((resolve) => {
    const tx = db.transaction('produtos', 'readwrite');
    tx.objectStore('produtos').put(produto);
    tx.oncomplete = () => resolve();
  });
}

function salvarCompra(compra) {
  return new Promise((resolve) => {
    const tx = db.transaction('compras', 'readwrite');
    tx.objectStore('compras').add(compra);
    tx.oncomplete = () => resolve();
  });
}

function listarComprasOrdenado() {
  return new Promise((resolve) => {
    const tx = db.transaction('compras', 'readonly');
    const req = tx.objectStore('compras').getAll();
    req.onsuccess = () => {
      const lista = req.result.sort((a, b) => b.data.localeCompare(a.data));
      resolve(lista);
    };
    req.onerror = () => resolve([]);
  });
}

// ---------- Estado da compra em andamento ----------
const CHAVE_COMPRA_ATUAL = 'soma_compra_atual';

function carregarCompraAtual() {
  try {
    const bruto = localStorage.getItem(CHAVE_COMPRA_ATUAL);
    return bruto ? JSON.parse(bruto) : [];
  } catch (e) {
    return [];
  }
}

function salvarCompraAtual(itens) {
  localStorage.setItem(CHAVE_COMPRA_ATUAL, JSON.stringify(itens));
}

let itensCompraAtual = carregarCompraAtual();

function formatarMoeda(valor) {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function totalDoItem(item) {
  return item.porPeso ? item.preco * item.peso : item.preco * item.quantidade;
}

function detalheDoItem(item) {
  return item.porPeso
    ? `${item.peso.toLocaleString('pt-BR', { minimumFractionDigits: 3 })}kg x ${formatarMoeda(item.preco)}/kg`
    : `${item.quantidade}x ${formatarMoeda(item.preco)}`;
}

function renderizarCompraAtual() {
  const lista = document.getElementById('listaItens');
  const totalEl = document.getElementById('totalCompra');
  const btnFinalizar = document.getElementById('btnFinalizar');

  lista.innerHTML = '';
  if (!itensCompraAtual.length) {
    lista.innerHTML = '<li class="vazio">Nenhum item escaneado ainda.</li>';
    btnFinalizar.disabled = true;
  } else {
    itensCompraAtual.forEach((item, indice) => {
      const li = document.createElement('li');
      li.innerHTML = `
        <div>
          <div class="item-nome">${escaparHtml(item.nome)}</div>
          <div class="item-detalhe">${detalheDoItem(item)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:4px;">
          <span class="item-preco">${formatarMoeda(totalDoItem(item))}</span>
          <button class="btn-remover-item" data-indice="${indice}" title="Remover">✕</button>
        </div>
      `;
      lista.appendChild(li);
    });
    btnFinalizar.disabled = false;
  }

  const total = itensCompraAtual.reduce((soma, i) => soma + totalDoItem(i), 0);
  totalEl.textContent = formatarMoeda(total);
}

function escaparHtml(texto) {
  const div = document.createElement('div');
  div.textContent = texto;
  return div.innerHTML;
}

document.getElementById('listaItens').addEventListener('click', (ev) => {
  const btn = ev.target.closest('.btn-remover-item');
  if (!btn) return;
  const indice = parseInt(btn.dataset.indice, 10);
  itensCompraAtual.splice(indice, 1);
  salvarCompraAtual(itensCompraAtual);
  renderizarCompraAtual();
});

// ---------- Navegação entre abas ----------
document.querySelectorAll('.aba-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.aba-btn').forEach((b) => b.classList.remove('ativa'));
    document.querySelectorAll('.tela').forEach((t) => t.classList.remove('ativa'));
    btn.classList.add('ativa');
    document.getElementById('tela' + capitalizar(btn.dataset.aba)).classList.add('ativa');
    if (btn.dataset.aba === 'historico') {
      renderizarHistorico();
    }
  });
});

function capitalizar(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// ---------- Modal de item (nome/preço/quantidade) ----------
let codigoBarrasAtual = null;

async function abrirModalItem(codigoBarras) {
  codigoBarrasAtual = codigoBarras;
  const produto = codigoBarras ? await getProduto(codigoBarras) : null;

  document.getElementById('itemTituloModal').textContent = produto ? 'Produto conhecido' : 'Novo produto';
  document.getElementById('itemCodigoModal').textContent = codigoBarras ? ('Código: ' + codigoBarras) : 'Sem código de barras (manual)';
  document.getElementById('campoNomeProduto').value = produto ? produto.nome : '';
  document.getElementById('campoPrecoProduto').value = produto ? produto.ultimoPreco : '';
  document.getElementById('campoQuantidadeProduto').value = 1;
  document.getElementById('campoPesoProduto').value = '';
  document.getElementById('campoPorPeso').checked = produto ? !!produto.ultimoPorPeso : false;
  atualizarCamposPeso();

  const infoPreco = document.getElementById('precoAnteriorInfo');
  if (produto && produto.ultimoPreco != null) {
    infoPreco.textContent = `Último preço registrado: ${formatarMoeda(produto.ultimoPreco)} (${produto.ultimaData || ''})`;
  } else {
    infoPreco.textContent = '';
  }

  document.getElementById('overlayItem').classList.remove('oculto');
  document.getElementById('campoNomeProduto').focus();
}

function atualizarCamposPeso() {
  const porPeso = document.getElementById('campoPorPeso').checked;
  document.getElementById('labelQuantidade').classList.toggle('oculto', porPeso);
  document.getElementById('labelPeso').classList.toggle('oculto', !porPeso);
  document.querySelector('#labelPreco').firstChild.textContent = porPeso ? 'Preço por kg (R$) ' : 'Preço (R$) ';
}

document.getElementById('campoPorPeso').addEventListener('change', atualizarCamposPeso);

document.getElementById('btnCancelarItem').addEventListener('click', () => {
  document.getElementById('overlayItem').classList.add('oculto');
});

document.getElementById('btnConfirmarItem').addEventListener('click', async () => {
  const nome = document.getElementById('campoNomeProduto').value.trim();
  const preco = parseFloat(document.getElementById('campoPrecoProduto').value);
  const porPeso = document.getElementById('campoPorPeso').checked;
  const quantidade = parseInt(document.getElementById('campoQuantidadeProduto').value, 10) || 1;
  const peso = parseFloat(document.getElementById('campoPesoProduto').value);

  if (!nome || isNaN(preco) || preco < 0) {
    alert('Preencha o nome e o preço corretamente.');
    return;
  }
  if (porPeso && (isNaN(peso) || peso <= 0)) {
    alert('Informe o peso corretamente.');
    return;
  }

  const hoje = new Date().toISOString().slice(0, 10);

  if (codigoBarrasAtual) {
    await salvarProduto({
      codigoBarras: codigoBarrasAtual,
      nome,
      ultimoPreco: preco,
      ultimaData: hoje,
      ultimoPorPeso: porPeso
    });
  }

  const item = { codigoBarras: codigoBarrasAtual, nome, preco, porPeso };
  if (porPeso) {
    item.peso = peso;
  } else {
    item.quantidade = quantidade;
  }
  itensCompraAtual.push(item);
  salvarCompraAtual(itensCompraAtual);
  renderizarCompraAtual();

  document.getElementById('overlayItem').classList.add('oculto');
});

document.getElementById('btnManual').addEventListener('click', () => {
  abrirModalItem(null);
});

// ---------- Finalizar compra ----------
document.getElementById('btnFinalizar').addEventListener('click', async () => {
  if (!itensCompraAtual.length) return;
  if (!confirm('Finalizar essa compra e salvar no histórico?')) return;

  const total = itensCompraAtual.reduce((soma, i) => soma + totalDoItem(i), 0);
  await salvarCompra({
    data: new Date().toISOString(),
    itens: itensCompraAtual,
    total
  });

  itensCompraAtual = [];
  salvarCompraAtual(itensCompraAtual);
  renderizarCompraAtual();
  alert('Compra salva no histórico!');
});

// ---------- Scanner de código de barras ----------
let scannerAtivo = null;

document.getElementById('btnEscanear').addEventListener('click', async () => {
  document.getElementById('overlayScanner').classList.remove('oculto');
  scannerAtivo = new Html5Qrcode('leitor');
  try {
    await scannerAtivo.start(
      { facingMode: 'environment' },
      {
        fps: 10,
        qrbox: { width: 260, height: 160 },
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128
        ]
      },
      async (textoDecodificado) => {
        await pararScanner();
        document.getElementById('overlayScanner').classList.add('oculto');
        abrirModalItem(textoDecodificado);
      },
      () => { /* ignora falhas de leitura quadro a quadro */ }
    );
  } catch (erro) {
    alert('Não foi possível acessar a câmera: ' + erro);
    document.getElementById('overlayScanner').classList.add('oculto');
  }
});

async function pararScanner() {
  if (scannerAtivo) {
    try { await scannerAtivo.stop(); await scannerAtivo.clear(); } catch (e) {}
    scannerAtivo = null;
  }
}

document.getElementById('btnCancelarScan').addEventListener('click', async () => {
  await pararScanner();
  document.getElementById('overlayScanner').classList.add('oculto');
});

// ---------- Histórico ----------
async function renderizarHistorico() {
  const termo = document.getElementById('buscaHistorico').value.trim().toLowerCase();
  const container = document.getElementById('listaHistoricoCompras');
  const compras = await listarComprasOrdenado();

  if (termo) {
    renderizarHistoricoPorProduto(termo, compras, container);
    return;
  }

  if (!compras.length) {
    container.innerHTML = '<p class="vazio-geral">Nenhuma compra finalizada ainda.</p>';
    return;
  }

  container.innerHTML = '';
  compras.forEach((compra) => {
    const div = document.createElement('div');
    div.className = 'compra-card';
    const dataFormatada = new Date(compra.data).toLocaleDateString('pt-BR');
    div.innerHTML = `
      <div class="compra-card-topo">
        <span>${dataFormatada}</span>
        <span>${formatarMoeda(compra.total)}</span>
      </div>
      <div class="compra-card-sub">${compra.itens.length} item(ns)</div>
    `;
    div.addEventListener('click', () => abrirDetalheCompra(compra));
    container.appendChild(div);
  });
}

function renderizarHistoricoPorProduto(termo, compras, container) {
  const encontrados = {};
  compras.forEach((compra) => {
    compra.itens.forEach((item) => {
      if (item.nome.toLowerCase().includes(termo)) {
        if (!encontrados[item.nome]) encontrados[item.nome] = [];
        encontrados[item.nome].push({ data: compra.data, preco: item.preco, porPeso: item.porPeso });
      }
    });
  });

  const nomes = Object.keys(encontrados);
  if (!nomes.length) {
    container.innerHTML = '<p class="vazio-geral">Nenhum produto encontrado nesse histórico.</p>';
    return;
  }

  container.innerHTML = '';
  nomes.forEach((nome) => {
    const precos = encontrados[nome].sort((a, b) => b.data.localeCompare(a.data));
    const div = document.createElement('div');
    div.className = 'historico-produto-card';
    const linhas = precos.map((p) => `
      <div class="preco-linha">
        <span>${new Date(p.data).toLocaleDateString('pt-BR')}</span>
        <span>${formatarMoeda(p.preco)}${p.porPeso ? '/kg' : ''}</span>
      </div>
    `).join('');
    div.innerHTML = `<h3>${escaparHtml(nome)}</h3>${linhas}`;
    container.appendChild(div);
  });
}

document.getElementById('buscaHistorico').addEventListener('input', renderizarHistorico);

function abrirDetalheCompra(compra) {
  document.getElementById('detalheCompraData').textContent = new Date(compra.data).toLocaleDateString('pt-BR');
  const lista = document.getElementById('detalheCompraItens');
  lista.innerHTML = '';
  compra.itens.forEach((item) => {
    const li = document.createElement('li');
    li.innerHTML = `
      <div>
        <div class="item-nome">${escaparHtml(item.nome)}</div>
        <div class="item-detalhe">${detalheDoItem(item)}</div>
      </div>
      <span class="item-preco">${formatarMoeda(totalDoItem(item))}</span>
    `;
    lista.appendChild(li);
  });
  document.getElementById('detalheCompraTotal').textContent = 'Total: ' + formatarMoeda(compra.total);
  document.getElementById('overlayDetalheCompra').classList.remove('oculto');
}

document.getElementById('btnFecharDetalhe').addEventListener('click', () => {
  document.getElementById('overlayDetalheCompra').classList.add('oculto');
});

// ---------- Inicialização ----------
abrirBanco().then((banco) => {
  db = banco;
  renderizarCompraAtual();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('service-worker.js').catch(() => {});
  });
}
