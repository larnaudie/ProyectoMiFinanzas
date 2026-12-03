import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link, useOutletContext, useParams } from "react-router-dom";
import {
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { Line } from "react-chartjs-2";
import { api } from "../../../services/api.js";
import { DashboardLoadingState } from "../../../components/DashboardLoadingState.jsx";
import {
  formatearMontoMoneda,
  MONEDAS_SOPORTADAS,
  obtenerMonedaMovimiento,
  obtenerMonedasCuenta,
} from "../../../utils/monedas.js";
import {
  EquivalenciaMontoUi,
  UiExchangeReference,
} from "../../../components/UiExchangeReference.jsx";
import { useCotizacionUi } from "../../../hooks/useCotizacionUi.js";
import { PlanesCuotasTarjeta } from "../../../components/PlanesCuotasTarjeta.jsx";
import { RegistroSubcategorias } from "../../../components/RegistroSubcategorias.jsx";
import { MovimientosPendientesDashboard } from "../../../components/MovimientosPendientesDashboard.jsx";
import { NavegacionSecciones } from "../../../components/NavegacionSecciones.jsx";
import { calcularDisponibleOperativoTarjeta } from "../../../utils/disponibleTarjeta.js";
import { construirRegistroGastosPorSubcategoria } from "../../../utils/registroSubcategorias.js";
import {
  calcularResultadoTarjetaGasto,
  esPagoTarjeta,
} from "../../../utils/resultadoEconomico.js";
import {
  esSaldoInicial,
  esTransferenciaInternaPorSubcategoria as esSubcategoriaTransferencia,
  resumirMovimientosMensuales,
  totalizarCampoEnUyu,
} from "../../../utils/resumenFinanciero.js";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
);

const MESES_DEL_ANIO = [
  { valor: "01", nombre: "Enero" },
  { valor: "02", nombre: "Febrero" },
  { valor: "03", nombre: "Marzo" },
  { valor: "04", nombre: "Abril" },
  { valor: "05", nombre: "Mayo" },
  { valor: "06", nombre: "Junio" },
  { valor: "07", nombre: "Julio" },
  { valor: "08", nombre: "Agosto" },
  { valor: "09", nombre: "Setiembre" },
  { valor: "10", nombre: "Octubre" },
  { valor: "11", nombre: "Noviembre" },
  { valor: "12", nombre: "Diciembre" },
];

const obtenerId = (valor) => {
  if (!valor) return "";
  return typeof valor === "object" ? valor._id || valor.id || "" : valor;
};

const numeroFinito = (valor) => {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
};

const crearMesesDelAnio = (anio) =>
  MESES_DEL_ANIO.map((mes) => `${anio}-${mes.valor}`);

const formatearMes = (clave) => {
  const fecha = new Date(`${clave}-01T00:00:00.000Z`);
  const texto = fecha.toLocaleDateString("es-UY", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

const formatearMonto = (monto, moneda) =>
  formatearMontoMoneda(numeroFinito(monto), moneda);

const formatearMontoCompacto = (monto, moneda) => {
  const prefijo = moneda === "USD" ? "US$" : moneda === "UI" ? "UI" : "$";
  const numero = numeroFinito(monto);
  return `${prefijo} ${new Intl.NumberFormat("es-UY", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(numero)}`;
};

const crearOpcionesGraficaTendencia = (moneda) => ({
  responsive: true,
  maintainAspectRatio: false,
  interaction: {
    mode: "index",
    intersect: false,
  },
  plugins: {
    legend: {
      position: "top",
      align: "end",
      labels: {
        usePointStyle: true,
        boxWidth: 8,
        color: "#38574f",
        font: { size: 11, weight: 700 },
      },
    },
    tooltip: {
      callbacks: {
        label: (context) => (
          `${context.dataset.label}: ${formatearMonto(context.parsed.y, moneda)}`
        ),
      },
    },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { color: "#637b74", font: { size: 10 } },
    },
    y: {
      beginAtZero: true,
      position: "left",
      grid: { color: "rgba(31, 91, 77, 0.08)" },
      ticks: {
        color: "#637b74",
        callback: (valor) => formatearMontoCompacto(valor, moneda),
      },
      title: {
        display: true,
        text: "Entradas / Salidas",
        color: "#637b74",
        font: { size: 10, weight: 700 },
      },
    },
    yAvg: {
      position: "right",
      grace: "20%",
      grid: {
        drawOnChartArea: true,
        color: (context) => (
          Number(context.tick.value) === 0
            ? "rgba(92, 76, 150, 0.32)"
            : "transparent"
        ),
        lineWidth: (context) => (Number(context.tick.value) === 0 ? 2 : 0),
      },
      ticks: {
        color: "#675b8e",
        callback: (valor) => formatearMontoCompacto(valor, moneda),
      },
      title: {
        display: true,
        text: "AVG ahorro / déficit",
        color: "#675b8e",
        font: { size: 10, weight: 700 },
      },
    },
  },
});

const formatearFecha = (fecha) => (
  fecha
    ? new Date(fecha).toLocaleDateString("es-UY", { timeZone: "UTC" })
    : "Sin fecha"
);

const cantidadMovimientosResumen = (totales = {}) => (
  Object.values(totales).reduce(
    (cantidad, total) => cantidad + numeroFinito(total?.cantidad),
    0,
  )
);

const cantidadPendientesResumen = (totales = {}) => (
  Object.values(totales).reduce(
    (cantidad, total) => cantidad + numeroFinito(total?.pendientes),
    0,
  )
);

const impactoConsumo = (gasto, campo) => {
  if (campo === "montoReal" && gasto.incluirMontoReal !== true) {
    return 0;
  }

  const monto = numeroFinito(gasto[campo]);
  if (gasto.tipoMovimiento === "reintegro") return -Math.abs(monto);
  return monto < 0 ? Math.abs(monto) : 0;
};

const impactoSaldoTarjeta = (gasto) => {
  const monto = Math.abs(numeroFinito(gasto.montoBancario));
  return ["pago", "reintegro"].includes(gasto.tipoMovimiento)
    ? -monto
    : monto;
};

const pagoOReintegroTarjeta = (gasto) => (
  ["pago", "reintegro"].includes(gasto.tipoMovimiento)
    ? Math.abs(numeroFinito(gasto.montoBancario))
    : 0
);

const crearAcumuladoMensual = (clave) => ({
  clave,
  montoBancario: 0,
  montoReal: 0,
  presupuesto: 0,
  variacion: 0,
  pagosTarjeta: 0,
  saldoTarjeta: 0,
  cantidad: 0,
  pendientes: 0,
});

function DashboardPage({ embedded = false }) {
  const { cuentaId } = useParams();
  const contextoLayout = useOutletContext() || {};
  const {
    menuAbierto,
    alEntrarMenu: mantenerMenuAbierto,
    alSalirMenu: permitirCerrarMenu,
    cuentaActual: cuentaActualLayout,
    cargandoCuentaActual,
    errorCuentaActual,
  } = contextoLayout;
  const cuentaSeleccionada = cuentaId || "todas";
  const anioActual = String(new Date().getFullYear());
  const cuentas = useSelector((state) => state.cuentas.cuentas);
  const [gastos, setGastos] = useState([]);
  const [resumenesTarjeta, setResumenesTarjeta] = useState([]);
  const [fechaModo, setFechaModo] = useState("mes");
  const [fechaMes, setFechaMes] = useState("");
  const [fechaAnio, setFechaAnio] = useState(anioActual);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [comparacionesContraidas, setComparacionesContraidas] = useState(false);
  const [resumenesContraidos, setResumenesContraidos] = useState({});
  const [panelCategoriasContraido, setPanelCategoriasContraido] = useState(false);
  const [panelResumenesContraido, setPanelResumenesContraido] = useState(false);
  const cuentaActual = cuentaActualLayout?._id === cuentaId
    ? cuentaActualLayout
    : cuentas.find((cuenta) => cuenta._id === cuentaSeleccionada);
  const esCuentaCredito = cuentaActual?.tipoCuenta === "credito";
  const idsCuentasDashboard = cuentaId || "";

  useEffect(() => {
    if (cuentaId && (cargandoCuentaActual || !cuentaActual)) {
      if (errorCuentaActual || (!cargandoCuentaActual && cuentas.length > 0)) {
        setError(errorCuentaActual || "No se encontró la cuenta solicitada.");
        setLoading(false);
      }
      return undefined;
    }

    let activo = true;

    setLoading(true);
    setError("");
    setResumenesTarjeta([]);
    setComparacionesContraidas(false);
    setResumenesContraidos({});
    setPanelCategoriasContraido(false);
    setPanelResumenesContraido(false);

    const cargarDashboard = async () => {
      try {
        const resumenesRequest = esCuentaCredito
          ? api.get(
            `/importaciones/cuentas/${cuentaId}/resumenes-tarjeta`,
          )
          : Promise.resolve({ data: { resumenes: [] } });
        const [gastosResponse, resumenesResponse] = await Promise.all([
          api.get("/gastos", {
            params: {
              vista: "dashboard",
              ...(idsCuentasDashboard ? { cuentaIds: idsCuentasDashboard } : {}),
            },
          }),
          resumenesRequest,
        ]);

        if (!activo) return;
        setGastos(gastosResponse.data.gastos || []);
        setResumenesTarjeta(resumenesResponse.data.resumenes || []);
      } catch (apiError) {
        if (!activo) return;
        console.error("Error al cargar el dashboard:", apiError);
        setError(
          apiError.response?.data?.message ||
            "No se pudieron cargar los datos del dashboard.",
        );
      } finally {
        if (activo) setLoading(false);
      }
    };

    cargarDashboard();

    return () => {
      activo = false;
    };
  }, [
    cuentaActual,
    cargandoCuentaActual,
    cuentaId,
    cuentas.length,
    errorCuentaActual,
    esCuentaCredito,
    idsCuentasDashboard,
  ]);

  const gastosDelDashboard = useMemo(
    () =>
      gastos.filter(
        (gasto) =>
          cuentaSeleccionada === "todas" ||
          obtenerId(gasto.cuentaId) === cuentaSeleccionada,
      ),
    [cuentaSeleccionada, gastos],
  );

  const aniosDisponibles = useMemo(
    () =>
      [
        ...new Set([
          anioActual,
          ...gastosDelDashboard
            .map((gasto) =>
              gasto.fecha ? String(gasto.fecha).slice(0, 4) : "",
            )
            .filter(Boolean),
        ]),
      ].sort((a, b) => b.localeCompare(a)),
    [anioActual, gastosDelDashboard],
  );

  const clavesMensualesDisponibles = useMemo(
    () =>
      [
        ...new Set(
          gastosDelDashboard
            .map((gasto) =>
              gasto.fecha ? String(gasto.fecha).slice(0, 7) : "",
            )
            .filter((clave) => /^\d{4}-\d{2}$/.test(clave)),
        ),
      ].sort(),
    [gastosDelDashboard],
  );

  const meses = useMemo(() => {
    if (fechaModo !== "mes") {
      return clavesMensualesDisponibles.length > 0
        ? clavesMensualesDisponibles
        : crearMesesDelAnio(anioActual);
    }

    if (fechaAnio) {
      return fechaMes
        ? [`${fechaAnio}-${fechaMes}`]
        : crearMesesDelAnio(fechaAnio);
    }

    const mesesFiltrados = fechaMes
      ? clavesMensualesDisponibles.filter(
          (clave) => clave.slice(5, 7) === fechaMes,
        )
      : clavesMensualesDisponibles;

    return mesesFiltrados.length > 0
      ? mesesFiltrados
      : crearMesesDelAnio(anioActual);
  }, [
    anioActual,
    clavesMensualesDisponibles,
    fechaAnio,
    fechaMes,
    fechaModo,
  ]);

  const monedasDashboard = useMemo(() => {
    if (cuentaActual) {
      return obtenerMonedasCuenta(cuentaActual);
    }

    const monedasEncontradas = new Set([
      ...cuentas.flatMap((cuenta) => obtenerMonedasCuenta(cuenta)),
      ...gastosDelDashboard.map((gasto) => {
        const cuentaGasto = cuentas.find(
          (cuenta) => cuenta._id === obtenerId(gasto.cuentaId),
        );
        return obtenerMonedaMovimiento(cuentaGasto, gasto.moneda);
      }),
    ]);
    const monedas = MONEDAS_SOPORTADAS.filter((moneda) =>
      monedasEncontradas.has(moneda),
    );

    return monedas.length > 0 ? monedas : ["UYU"];
  }, [cuentaActual, cuentas, gastosDelDashboard]);
  const manejaUi = monedasDashboard.includes("UI");
  const requiereCotizacionCredito = esCuentaCredito
    && monedasDashboard.includes("UYU")
    && monedasDashboard.includes("USD");
  const requiereCotizacionConsolidada = !cuentaActual
    && !esCuentaCredito
    && monedasDashboard.some((moneda) => moneda !== "UYU");
  const cotizacionUi = useCotizacionUi(
    manejaUi || requiereCotizacionCredito || requiereCotizacionConsolidada,
  );

  const resumenesFiltrados = useMemo(() => {
    if (!esCuentaCredito) return [];

    return resumenesTarjeta.filter((resumen) => {
      const claveCierre = resumen.cierre
        ? String(resumen.cierre).slice(0, 7)
        : "";
      if (fechaModo !== "mes") return true;
      if (fechaAnio && claveCierre.slice(0, 4) !== fechaAnio) return false;
      if (fechaMes && claveCierre.slice(5, 7) !== fechaMes) return false;
      return true;
    });
  }, [
    esCuentaCredito,
    fechaAnio,
    fechaMes,
    fechaModo,
    resumenesTarjeta,
  ]);

  const gastosPorResumen = useMemo(() => {
    const agrupados = new Map();

    gastosDelDashboard.forEach((gasto) => {
      const resumenId = obtenerId(gasto.resumenTarjetaId);
      if (!resumenId) return;
      const movimientos = agrupados.get(resumenId) || [];
      movimientos.push(gasto);
      agrupados.set(resumenId, movimientos);
    });

    agrupados.forEach((movimientos) => {
      movimientos.sort(
        (a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0),
      );
    });

    return agrupados;
  }, [gastosDelDashboard]);

  const datosMensualesPorMoneda = useMemo(() => {
    const cuentasPorId = new Map(
      cuentas.map((cuenta) => [cuenta._id, cuenta]),
    );
    const gastosPorId = new Map(
      gastosDelDashboard.map((gasto) => [obtenerId(gasto._id), gasto]),
    );
    const clavesPermitidas = new Set(meses);
    const movimientosInternosVinculados = new Set();

    gastosDelDashboard.forEach((gasto) => {
      const referenciaPoblada = gasto.origen?.referenciaId;
      if (!referenciaPoblada || typeof referenciaPoblada !== "object") return;

      const referenciaId = obtenerId(referenciaPoblada);
      if (!referenciaId) return;
      const gastoId = obtenerId(gasto._id);
      const referencia = gastosPorId.get(referenciaId) || referenciaPoblada;
      if (esPagoTarjeta(gasto) || esPagoTarjeta(referencia)) return;
      movimientosInternosVinculados.add(gastoId);
      movimientosInternosVinculados.add(referenciaId);
    });

    const acumuladosPorMoneda = Object.fromEntries(
      monedasDashboard.map((moneda) => [
        moneda,
        new Map(
          meses.map((clave) => [clave, crearAcumuladoMensual(clave)]),
        ),
      ]),
    );

    gastosDelDashboard.forEach((gasto) => {
      const clave = gasto.fecha ? String(gasto.fecha).slice(0, 7) : "";
      const gastoCuentaId = obtenerId(gasto.cuentaId);
      const cuentaGasto = cuentasPorId.get(gastoCuentaId);
      const monedaGasto = obtenerMonedaMovimiento(
        cuentaGasto,
        gasto.moneda,
      );
      const acumulado =
        acumuladosPorMoneda[monedaGasto]?.get(clave);

      if (!clavesPermitidas.has(clave) || !acumulado) return;

      if (gasto.estado === "pendiente") {
        acumulado.pendientes += 1;
        return;
      }
      if (gasto.estado !== "creado") return;
      if (esSaldoInicial(gasto)) return;

      const esMovimientoInterno =
        movimientosInternosVinculados.has(obtenerId(gasto._id))
        || esSubcategoriaTransferencia(gasto);
      if (!esMovimientoInterno) {
        acumulado.montoBancario += impactoConsumo(
          gasto,
          "montoBancario",
        );
        if (cuentaGasto?.tipoCuenta === "credito") {
          acumulado.pagosTarjeta += pagoOReintegroTarjeta(gasto);
          acumulado.saldoTarjeta += impactoSaldoTarjeta(gasto);
        } else {
          acumulado.montoReal += impactoConsumo(gasto, "montoReal");
        }
      }

      if (cuentaGasto?.tipoCuenta === "credito") {
        acumulado.variacion += calcularResultadoTarjetaGasto(gasto);
      }
      acumulado.cantidad += 1;
    });

    return Object.fromEntries(
      monedasDashboard.map((moneda) => [
        moneda,
        meses.map((clave) =>
          acumuladosPorMoneda[moneda].get(clave),
        ),
      ]),
    );
  }, [
    cuentas,
    gastosDelDashboard,
    meses,
    monedasDashboard,
  ]);

  const ahorroPorMes = useMemo(
    () => new Map(
      meses.map((clave) => [
        clave,
        resumirMovimientosMensuales({
          gastos,
          cuentas,
          periodo: clave,
          cuentaId: cuentaActual?._id || "",
        }),
      ]),
    ),
    [cuentaActual?._id, cuentas, gastos, meses],
  );

  const mesesTendencia = useMemo(() => {
    if (fechaModo === "mes" && fechaAnio) {
      return crearMesesDelAnio(fechaAnio);
    }

    return clavesMensualesDisponibles.length > 0
      ? clavesMensualesDisponibles
      : crearMesesDelAnio(anioActual);
  }, [anioActual, clavesMensualesDisponibles, fechaAnio, fechaModo]);

  const ahorroTendenciaPorMes = useMemo(
    () => new Map(
      mesesTendencia.map((clave) => [
        clave,
        resumirMovimientosMensuales({
          gastos,
          cuentas,
          periodo: clave,
          cuentaId: cuentaActual?._id || "",
        }),
      ]),
    ),
    [cuentaActual?._id, cuentas, gastos, mesesTendencia],
  );

  const tendenciasPorMoneda = useMemo(
    () => Object.fromEntries(
      monedasDashboard.map((moneda) => {
        const resultadosAnteriores = [];
        const entradas = [];
        const salidas = [];
        const promedioMovil = [];

        mesesTendencia.forEach((clave) => {
          const resumen = ahorroTendenciaPorMes.get(clave)?.[moneda];
          const tieneDatos = numeroFinito(resumen?.cantidad) > 0;

          if (!tieneDatos) {
            entradas.push(null);
            salidas.push(null);
            promedioMovil.push(null);
            return;
          }

          const entrada = numeroFinito(resumen.ingresosExternos);
          const salida = numeroFinito(resumen.egresosExternos);
          const resultado = Number((entrada - salida).toFixed(2));
          resultadosAnteriores.push(resultado);
          const ventana = resultadosAnteriores.slice(-3);
          const promedio = ventana.reduce((total, valor) => total + valor, 0)
            / ventana.length;

          entradas.push(entrada);
          salidas.push(salida);
          promedioMovil.push(Number(promedio.toFixed(2)));
        });

        const ultimoPromedio = [...promedioMovil]
          .reverse()
          .find((valor) => valor !== null) ?? null;

        return [moneda, {
          entradas,
          salidas,
          promedioMovil,
          ultimoPromedio,
          tieneDatos: entradas.some((valor) => valor !== null),
          chartData: {
            labels: mesesTendencia.map((clave) => (
              formatearMes(clave).replace(/ de \d{4}$/i, "")
            )),
            datasets: [
              {
                label: "Ingresos externos",
                data: entradas,
                borderColor: "#176b5b",
                backgroundColor: "#176b5b",
                pointBackgroundColor: "#176b5b",
                pointRadius: 3,
                pointHoverRadius: 5,
                borderWidth: 2.5,
                tension: 0.28,
                spanGaps: false,
                yAxisID: "y",
              },
              {
                label: "Gastos externos",
                data: salidas,
                borderColor: "#d46658",
                backgroundColor: "#d46658",
                pointBackgroundColor: "#d46658",
                pointRadius: 3,
                pointHoverRadius: 5,
                borderWidth: 2.5,
                tension: 0.28,
                spanGaps: false,
                yAxisID: "y",
              },
              {
                label: "AVG ahorro/déficit (3 meses)",
                data: promedioMovil,
                borderColor: "#675b8e",
                backgroundColor: "#675b8e",
                pointBackgroundColor: promedioMovil.map((valor) => (
                  valor !== null && valor < 0 ? "#c84c42" : "#28826d"
                )),
                pointBorderColor: "#ffffff",
                pointBorderWidth: 1.5,
                pointRadius: 4,
                pointHoverRadius: 6,
                borderWidth: 2.5,
                borderDash: [7, 5],
                tension: 0.32,
                spanGaps: false,
                yAxisID: "yAvg",
              },
            ],
          },
        }];
      }),
    ),
    [ahorroTendenciaPorMes, mesesTendencia, monedasDashboard],
  );

  const ahorroDelPeriodoPorMoneda = useMemo(
    () => Object.fromEntries(
      monedasDashboard.map((moneda) => {
        const total = [...ahorroPorMes.values()].reduce(
          (acumulado, resumen) => {
            const datos = resumen[moneda];
            acumulado.cantidad += numeroFinito(datos?.cantidad);
            acumulado.ingresosBancarios += numeroFinito(datos?.ingresosBancarios);
            acumulado.egresosBancarios += numeroFinito(datos?.egresosBancarios);
            acumulado.ingresosExternos += numeroFinito(datos?.ingresosExternos);
            acumulado.egresosExternos += numeroFinito(datos?.egresosExternos);
            acumulado.transferenciasRecibidas += numeroFinito(
              datos?.transferenciasRecibidas,
            );
            acumulado.transferenciasEnviadas += numeroFinito(
              datos?.transferenciasEnviadas,
            );
            return acumulado;
          },
          {
            cantidad: 0,
            ingresosBancarios: 0,
            egresosBancarios: 0,
            ingresosExternos: 0,
            egresosExternos: 0,
            transferenciasRecibidas: 0,
            transferenciasEnviadas: 0,
          },
        );

        total.resultadoBancario = Number((
          total.ingresosBancarios - total.egresosBancarios
        ).toFixed(2));
        total.resultadoExterno = Number((
          total.ingresosExternos - total.egresosExternos
        ).toFixed(2));
        total.resultadoTransferencias = Number((
          total.transferenciasRecibidas - total.transferenciasEnviadas
        ).toFixed(2));
        return [moneda, total];
      }),
    ),
    [ahorroPorMes, monedasDashboard],
  );

  const resultadoConsolidado = useMemo(() => {
    if (cuentaActual || esCuentaCredito) return null;

    const entradasUyu = totalizarCampoEnUyu(
      ahorroDelPeriodoPorMoneda,
      "ingresosExternos",
      cotizacionUi.cotizacion,
    );
    const salidasUyu = totalizarCampoEnUyu(
      ahorroDelPeriodoPorMoneda,
      "egresosExternos",
      cotizacionUi.cotizacion,
    );
    const resultadoUyu = totalizarCampoEnUyu(
      ahorroDelPeriodoPorMoneda,
      "resultadoExterno",
      cotizacionUi.cotizacion,
    );
    const uyuPorDolar = numeroFinito(
      cotizacionUi.cotizacion?.usd?.uyuPorDolar,
    );

    return {
      entradasUyu,
      salidasUyu,
      resultadoUyu,
      resultadoUsd:
        resultadoUyu !== null && uyuPorDolar > 0
          ? Number((resultadoUyu / uyuPorDolar).toFixed(2))
          : null,
      uyuPorDolar,
    };
  }, [
    ahorroDelPeriodoPorMoneda,
    cotizacionUi.cotizacion,
    cuentaActual,
    esCuentaCredito,
  ]);

  const totalesPorMoneda = useMemo(
    () =>
      Object.fromEntries(
        monedasDashboard.map((moneda) => [
          moneda,
          datosMensualesPorMoneda[moneda].reduce(
            (resultado, mes) => ({
              montoBancario:
                resultado.montoBancario + mes.montoBancario,
              montoReal: resultado.montoReal + mes.montoReal,
              presupuesto:
                resultado.presupuesto + mes.presupuesto,
              variacion: resultado.variacion + mes.variacion,
              pagosTarjeta:
                resultado.pagosTarjeta + mes.pagosTarjeta,
              saldoTarjeta:
                resultado.saldoTarjeta + mes.saldoTarjeta,
              pendientes: resultado.pendientes + mes.pendientes,
            }),
            {
              montoBancario: 0,
              montoReal: 0,
              presupuesto: 0,
              variacion: 0,
              pagosTarjeta: 0,
              saldoTarjeta: 0,
              pendientes: 0,
            },
          ),
        ]),
      ),
    [datosMensualesPorMoneda, monedasDashboard],
  );

  const maximosComparacionPorMoneda = useMemo(
    () => Object.fromEntries(
      monedasDashboard.map((moneda) => [
        moneda,
        Math.max(
          1,
          ...datosMensualesPorMoneda[moneda].flatMap((mes) => {
            if (esCuentaCredito) {
              return [mes.montoBancario, mes.pagosTarjeta];
            }
            const ahorroMes = ahorroPorMes.get(mes.clave)?.[moneda];
            return [
              numeroFinito(ahorroMes?.ingresosExternos),
              numeroFinito(ahorroMes?.egresosExternos),
            ];
          }),
        ),
      ]),
    ),
    [
      datosMensualesPorMoneda,
      ahorroPorMes,
      esCuentaCredito,
      monedasDashboard,
    ],
  );

  const ultimoResumenFiltrado = useMemo(
    () => [...resumenesFiltrados].sort(
      (a, b) => new Date(b.cierre || 0) - new Date(a.cierre || 0),
    )[0] || null,
    [resumenesFiltrados],
  );

  const disponibleOperativoTarjeta = useMemo(
    () => (
      esCuentaCredito && ultimoResumenFiltrado
        ? calcularDisponibleOperativoTarjeta(
          ultimoResumenFiltrado,
          cotizacionUi.cotizacion,
        )
        : null
    ),
    [
      cotizacionUi.cotizacion,
      esCuentaCredito,
      ultimoResumenFiltrado,
    ],
  );

  const desgloseCategoriasTarjeta = useMemo(() => {
    if (!esCuentaCredito) return [];

    const mesesPermitidos = new Set(meses);
    const agrupados = new Map();

    gastosDelDashboard.forEach((gasto) => {
      const claveMes = gasto.fecha ? String(gasto.fecha).slice(0, 7) : "";
      if (
        gasto.estado !== "creado"
        || !mesesPermitidos.has(claveMes)
        || gasto.tipoMovimiento === "pago"
      ) {
        return;
      }

      const categoria =
        gasto.categoriaId?.nombreCategoria || "Sin categoría";
      const subcategoria =
        gasto.subcategoriaId?.nombreSubcategoria || "Sin subcategoría";
      const moneda = obtenerMonedaMovimiento(cuentaActual, gasto.moneda);
      const clave = `${categoria}|${subcategoria}`;
      const fila = agrupados.get(clave) || {
        categoria,
        subcategoria,
        montos: {},
      };

      fila.montos[moneda] = numeroFinito(fila.montos[moneda])
        + impactoSaldoTarjeta(gasto);
      agrupados.set(clave, fila);
    });

    return [...agrupados.values()].sort((a, b) => {
      const totalA = Object.values(a.montos)
        .reduce((total, monto) => total + Math.abs(numeroFinito(monto)), 0);
      const totalB = Object.values(b.montos)
        .reduce((total, monto) => total + Math.abs(numeroFinito(monto)), 0);
      return totalB - totalA;
    });
  }, [
    cuentaActual,
    esCuentaCredito,
    gastosDelDashboard,
    meses,
  ]);

  const registroGastosSubcategorias = useMemo(
    () => construirRegistroGastosPorSubcategoria({
      gastos: gastosDelDashboard,
      cuentas,
      meses,
    }),
    [cuentas, gastosDelDashboard, meses],
  );

  const movimientosPendientesFiltrados = useMemo(() => {
    const mesesPermitidos = new Set(meses);

    return gastosDelDashboard
      .filter((gasto) => {
        const claveMes = gasto.fecha ? String(gasto.fecha).slice(0, 7) : "";
        return gasto.estado === "pendiente" && mesesPermitidos.has(claveMes);
      })
      .sort((a, b) => (
        new Date(b.fecha || 0) - new Date(a.fecha || 0)
        || String(a.detalle || "").localeCompare(String(b.detalle || ""), "es")
      ));
  }, [gastosDelDashboard, meses]);

  const pendientesTotales = monedasDashboard.reduce(
    (total, moneda) => total + totalesPorMoneda[moneda].pendientes,
    0,
  );
  const tituloCuenta = cuentaActual?.nombreCuenta || "Todas las cuentas";
  const nombreMesSeleccionado =
    MESES_DEL_ANIO.find((mes) => mes.valor === fechaMes)?.nombre || "";
  const periodoSeleccionado =
    fechaModo !== "mes"
      ? "Todos los períodos"
      : [
          nombreMesSeleccionado || "Todos los meses",
          fechaAnio ? `de ${fechaAnio}` : "de todos los años",
        ].join(" ");

  const seccionesDashboard = [
    { id: "dashboard-resumen", etiqueta: "Resumen mensual" },
    ...(pendientesTotales > 0
      ? [{
          id: "dashboard-movimientos-pendientes",
          etiqueta: "Movimientos pendientes",
        }]
      : []),
    ...(esCuentaCredito && disponibleOperativoTarjeta
      ? [{
          id: "dashboard-conciliacion",
          etiqueta: "Conciliación del límite",
        }]
      : []),
    ...(!esCuentaCredito
      ? [{
          id: "dashboard-registro-subcategorias",
          etiqueta: "Registro por subcategoría",
        }]
      : []),
    { id: "dashboard-comparaciones", etiqueta: "Comparaciones" },
    ...(esCuentaCredito
      ? [
          {
            id: "dashboard-categorias",
            etiqueta: "Categorías y subcategorías",
          },
          { id: "dashboard-resumenes", etiqueta: "Resúmenes del período" },
        ]
      : []),
  ];

  const cambiarModoFecha = (valor) => {
    setFechaModo(valor);
    if (valor === "mes" && !fechaAnio) setFechaAnio(anioActual);
  };

  const alternarComparacion = () => {
    setComparacionesContraidas((estadoActual) => !estadoActual);
  };

  const alternarResumen = (resumenId) => {
    setResumenesContraidos((estadoActual) => ({
      ...estadoActual,
      [resumenId]: !estadoActual[resumenId],
    }));
  };

  if (loading) {
    return (
      <section
        className={embedded ? "dashboard-page dashboard-page-embedded" : "page-section"}
      >
        <DashboardLoadingState nombreCuenta={cuentaActual?.nombreCuenta} />
      </section>
    );
  }

  return (
    <section
      className={`${embedded ? "" : "page-section "}dashboard-page${embedded ? " dashboard-page-embedded" : ""}`}
    >
      <nav
        className="expense-floating-actions secondary-sidebar-actions section-navigation-only"
        aria-label="Navegación de secciones del dashboard"
        onMouseEnter={menuAbierto ? mantenerMenuAbierto : undefined}
        onMouseLeave={menuAbierto ? permitirCerrarMenu : undefined}
      >
        <NavegacionSecciones secciones={seccionesDashboard} />
      </nav>

      {!embedded && cuentas.length > 0 && (
        <nav
          className="dashboard-account-shortcuts dashboard-account-shortcuts-top"
          aria-label="Cambiar dashboard de cuenta"
        >
          <span>Tus cuentas</span>
          <div>
            <Link
              className={cuentaSeleccionada === "todas" ? "is-active" : ""}
              aria-current={
                cuentaSeleccionada === "todas" ? "page" : undefined
              }
              to="/dashboard"
            >
              Todas las cuentas
            </Link>
            {cuentas.map((cuenta) => {
              const activa = cuentaSeleccionada === cuenta._id;

              return (
                <Link
                  key={cuenta._id}
                  className={activa ? "is-active" : ""}
                  aria-current={activa ? "page" : undefined}
                  to={`/cuentas/${cuenta._id}/dashboard`}
                >
                  {cuenta.nombreCuenta}
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      <header className="page-header dashboard-header">
        <div>
          <p className="eyebrow">Visión mensual</p>
          <h1>
            {cuentaActual
              ? `Dashboard · ${cuentaActual.nombreCuenta}`
              : "Dashboard general"}
          </h1>
          <p>
            {esCuentaCredito
              ? "Analizá consumos bancarios, categorías y deuda de la tarjeta por mes y por resumen."
              : cuentaActual
                ? "Analizá el monto bancario, el monto real y el ahorro de esta cuenta mes a mes."
                : "Compará todas tus cuentas por mes, con los importes separados por moneda."}
          </p>
        </div>
        {cuentaActual && (
          <div className="action-row">
            <Link
              className="primary-link"
              to={`/cuentas/${cuentaActual._id}/gastos`}
            >
              Ver movimientos
            </Link>
          </div>
        )}
      </header>

      {error && <p className="inline-error">{error}</p>}

      {manejaUi && (
        <UiExchangeReference
          cotizacion={cotizacionUi.cotizacion}
          cargando={cotizacionUi.cargando}
          error={cotizacionUi.error}
          onActualizar={cotizacionUi.actualizar}
        />
      )}

      <section
        id="dashboard-resumen"
        className="dashboard-filters page-scroll-section"
        aria-label="Filtros del dashboard"
      >
        <label>
          Fecha
          <select
            value={fechaModo}
            onChange={(event) => cambiarModoFecha(event.target.value)}
          >
            <option value="">Sin filtro</option>
            <option value="mes">Por mes</option>
          </select>
        </label>

        {fechaModo === "mes" && (
          <>
            <label>
              Mes
              <select
                value={fechaMes}
                onChange={(event) => setFechaMes(event.target.value)}
              >
                <option value="">Todos los meses</option>
                {MESES_DEL_ANIO.map((mes) => (
                  <option key={mes.valor} value={mes.valor}>
                    {mes.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Año
              <select
                value={fechaAnio}
                onChange={(event) => setFechaAnio(event.target.value)}
              >
                <option value="">Todos los años</option>
                {aniosDisponibles.map((anio) => (
                  <option key={anio} value={anio}>
                    {anio}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <div className="dashboard-filter-context">
          <span>Analizando</span>
          <strong>
            {tituloCuenta} · {periodoSeleccionado}
          </strong>
        </div>
      </section>

      {!cuentaActual && !esCuentaCredito && (
        <section
          className={`dashboard-consolidated-result ${
            numeroFinito(resultadoConsolidado?.resultadoUyu) < 0
              ? "is-deficit"
              : "is-saving"
          }`}
          aria-labelledby="dashboard-consolidated-title"
        >
          <div className="dashboard-consolidated-copy">
            <span className="dashboard-consolidated-eyebrow">
              Todas tus cuentas · monedas convertidas a UYU
            </span>
            <h2 id="dashboard-consolidated-title">
              {resultadoConsolidado?.resultadoUyu === null
                ? "Resultado neto consolidado"
                : numeroFinito(resultadoConsolidado?.resultadoUyu) < 0
                  ? "Déficit neto consolidado"
                  : "Ahorro neto consolidado"}
            </h2>
            {resultadoConsolidado?.resultadoUyu === null ? (
              <strong className="dashboard-consolidated-loading">
                {cotizacionUi.cargando
                  ? "Convirtiendo monedas con la referencia del BCU..."
                  : cotizacionUi.error || "Falta una cotización para combinar las monedas."}
              </strong>
            ) : (
              <>
                <strong className="dashboard-consolidated-amount">
                  {formatearMonto(
                    Math.abs(resultadoConsolidado.resultadoUyu),
                    "UYU",
                  )}
                </strong>
                {resultadoConsolidado.resultadoUsd !== null && (
                  <small>
                    ≈ {formatearMonto(
                      Math.abs(resultadoConsolidado.resultadoUsd),
                      "USD",
                    )}
                  </small>
                )}
              </>
            )}
            <p>
              Es el resultado económico del período después de convertir cada
              moneda. Las transferencias entre tus propias cuentas no se suman
              como ingreso ni como gasto.
            </p>
          </div>

          <div className="dashboard-consolidated-formula">
            <div>
              <span>Entradas externas equivalentes</span>
              <strong>
                {resultadoConsolidado?.entradasUyu === null
                  ? "—"
                  : formatearMonto(resultadoConsolidado.entradasUyu, "UYU")}
              </strong>
            </div>
            <span className="dashboard-formula-operator">−</span>
            <div>
              <span>Salidas externas equivalentes</span>
              <strong>
                {resultadoConsolidado?.salidasUyu === null
                  ? "—"
                  : formatearMonto(resultadoConsolidado.salidasUyu, "UYU")}
              </strong>
            </div>
            <span className="dashboard-formula-operator">=</span>
            <div>
              <span>Resultado neto</span>
              <strong>
                {resultadoConsolidado?.resultadoUyu === null
                  ? "—"
                  : formatearMonto(resultadoConsolidado.resultadoUyu, "UYU")}
              </strong>
            </div>
            {resultadoConsolidado?.uyuPorDolar > 0 && (
              <small>
                Referencia BCU: US$ 1 = {formatearMonto(
                  resultadoConsolidado.uyuPorDolar,
                  "UYU",
                )}
                {cotizacionUi.cotizacion?.usd?.fecha
                  ? ` · ${formatearFecha(cotizacionUi.cotizacion.usd.fecha)}`
                  : ""}
              </small>
            )}
          </div>
        </section>
      )}

      <section className="dashboard-kpis">
        <article>
          <span>{esCuentaCredito ? "Consumos de tarjeta" : "Salidas bancarias"}</span>
          {monedasDashboard.map((moneda) => (
            <div className="dashboard-kpi-value" key={moneda}>
              <strong>
                {formatearMonto(
                  esCuentaCredito
                    ? totalesPorMoneda[moneda].montoBancario
                    : ahorroDelPeriodoPorMoneda[moneda].egresosBancarios,
                  moneda,
                )}
              </strong>
              {moneda === "UI" && (
                <EquivalenciaMontoUi
                  monto={
                    esCuentaCredito
                      ? totalesPorMoneda[moneda].montoBancario
                      : ahorroDelPeriodoPorMoneda[moneda].egresosBancarios
                  }
                  cotizacion={cotizacionUi.cotizacion}
                />
              )}
            </div>
          ))}
          <small>
            {esCuentaCredito
              ? "Compras y cuotas de los meses filtrados"
              : cuentaActual
                ? "Incluye gastos y transferencias salientes de esta cuenta"
                : "Excluye transferencias propias en el consolidado"}
          </small>
        </article>
        <article>
          <span>{esCuentaCredito ? "Pagos y reintegros" : "Monto real"}</span>
          {monedasDashboard.map((moneda) => (
            <div className="dashboard-kpi-value" key={moneda}>
              <strong>
                {formatearMonto(
                  esCuentaCredito
                    ? totalesPorMoneda[moneda].pagosTarjeta
                    : totalesPorMoneda[moneda].montoReal,
                  moneda,
                )}
              </strong>
              {moneda === "UI" && (
                <EquivalenciaMontoUi
                  monto={
                    esCuentaCredito
                      ? totalesPorMoneda[moneda].pagosTarjeta
                      : totalesPorMoneda[moneda].montoReal
                  }
                  cotizacion={cotizacionUi.cotizacion}
                />
              )}
            </div>
          ))}
          <small>
            {esCuentaCredito
              ? "Reducen la deuda; no generan impacto económico en la tarjeta"
              : "Impacto personal acumulado de los meses filtrados"}
          </small>
        </article>
        <article>
          <span>
            {esCuentaCredito
              ? "Deuda al último cierre"
              : cuentaActual
                ? "Movimiento neto de la cuenta"
                : "Resultado externo por moneda"}
          </span>
          {esCuentaCredito ? (
            monedasDashboard.map((moneda) => {
              const totalCierre = ultimoResumenFiltrado?.totales?.[moneda];
              const resultado = numeroFinito(totalCierre?.deuda);
              return (
              <div className="dashboard-kpi-value" key={moneda}>
                <strong
                  className={
                    totalCierre?.excesoLimite > 0
                      ? "dashboard-value-negative"
                      : resultado < 0
                      ? "dashboard-value-negative"
                      : "dashboard-value-positive"
                  }
                >
                  {formatearMonto(resultado, moneda)}
                </strong>
                {moneda === "UI" && (
                  <EquivalenciaMontoUi
                    monto={resultado}
                    cotizacion={cotizacionUi.cotizacion}
                  />
                )}
                {totalCierre && (
                  <span className="dashboard-kpi-context">
                    {totalCierre.excesoLimite > 0
                      ? `Excede el límite en ${formatearMonto(totalCierre.excesoLimite, moneda)}`
                      : `Disponible operativo ${formatearMonto(totalCierre.disponible, moneda)}`}
                  </span>
                )}
              </div>
              );
            })
          ) : monedasDashboard.map((moneda) => {
            const resumen = ahorroDelPeriodoPorMoneda[moneda];
            const resultado = numeroFinito(
              cuentaActual
                ? resumen?.resultadoBancario
                : resumen?.resultadoExterno,
            );
            const disponible = numeroFinito(resumen?.cantidad) > 0;
            const etiqueta = cuentaActual
              ? resultado < 0
                ? "Disminución neta"
                : resultado > 0
                  ? "Aumento neto"
                  : "Sin variación"
              : resultado < 0
                ? "Déficit"
                : resultado > 0
                  ? "Ahorro"
                  : "Sin diferencia";

            return (
              <div className="dashboard-kpi-value" key={moneda}>
                <strong
                  className={
                    resultado < 0
                      ? "dashboard-value-negative"
                      : "dashboard-value-positive"
                  }
                >
                  {disponible
                    ? `${etiqueta}: ${formatearMonto(Math.abs(resultado), moneda)}`
                    : `Sin datos en ${moneda}`}
                </strong>
                {disponible && (
                  <span className="dashboard-kpi-context">
                    {cuentaActual ? "Entradas bancarias" : "Ingresos externos"}{" "}
                    {formatearMonto(
                      cuentaActual
                        ? resumen.ingresosBancarios
                        : resumen.ingresosExternos,
                      moneda,
                    )}
                    {" · "}
                    {cuentaActual ? "Salidas bancarias" : "Gastos externos"}{" "}
                    {formatearMonto(
                      cuentaActual
                        ? resumen.egresosBancarios
                        : resumen.egresosExternos,
                      moneda,
                    )}
                  </span>
                )}
              </div>
            );
          })}
          <small>
            {esCuentaCredito
              ? ultimoResumenFiltrado
                ? `Cierre ${formatearFecha(ultimoResumenFiltrado.cierre)}; sin monto real`
                : "Todavía no hay un resumen dentro del período"
              : cuentaActual
                ? "Incluye transferencias propias: describe el flujo de la cuenta, no una pérdida económica"
                : "No es saldo disponible: cada moneda se muestra sin mezclar; el consolidado está arriba"}
          </small>
        </article>
        {!esCuentaCredito && cuentaActual && (
          <article>
            <span>Resultado económico externo</span>
            {monedasDashboard.map((moneda) => {
              const resumen = ahorroDelPeriodoPorMoneda[moneda];
              const resultado = numeroFinito(resumen?.resultadoExterno);
              const disponible = numeroFinito(resumen?.cantidad) > 0;
              const etiqueta = resultado < 0
                ? "Déficit económico"
                : resultado > 0
                  ? "Ahorro económico"
                  : "Sin diferencia";

              return (
                <div className="dashboard-kpi-value" key={moneda}>
                  <strong
                    className={
                      resultado < 0
                        ? "dashboard-value-negative"
                        : "dashboard-value-positive"
                    }
                  >
                    {disponible
                      ? `${etiqueta}: ${formatearMonto(Math.abs(resultado), moneda)}`
                      : `Sin datos en ${moneda}`}
                  </strong>
                  {disponible && (
                    <>
                      <span className="dashboard-kpi-context">
                        Ingresos externos {formatearMonto(resumen.ingresosExternos, moneda)}
                        {" · "}
                        Gastos externos {formatearMonto(resumen.egresosExternos, moneda)}
                      </span>
                      <span className="dashboard-kpi-context">
                        Transferencias netas {formatearMonto(
                          resumen.resultadoTransferencias,
                          moneda,
                        )}
                      </span>
                    </>
                  )}
                </div>
              );
            })}
            <small>Excluye transferencias entre tus propias cuentas.</small>
          </article>
        )}
        <article
          className={pendientesTotales > 0 ? "dashboard-pending-kpi is-clickable" : "dashboard-pending-kpi"}
        >
          {pendientesTotales > 0 && (
            <a
              className="dashboard-kpi-overlay-link"
              href="#dashboard-movimientos-pendientes"
              aria-label={`Ver ${pendientesTotales} movimientos pendientes`}
            />
          )}
          <span>Movimientos pendientes</span>
          <strong>{pendientesTotales}</strong>
          <small>
            {pendientesTotales > 0
              ? "Ver lista dentro del período filtrado →"
              : "Dentro de los meses filtrados"}
          </small>
        </article>
      </section>

      {!esCuentaCredito && (
        <section className="savings-trend-card" aria-labelledby="savings-trend-title">
          <header className="savings-trend-header">
            <div>
              <span className="page-eyebrow">Tendencia financiera</span>
              <h2 id="savings-trend-title">Resultado económico en el tiempo</h2>
              <p>
                Ingresos y gastos externos usan la escala izquierda. AVG muestra
                en la escala derecha el promedio móvil del resultado económico
                de hasta tres meses. Las transferencias propias no alteran esta tendencia.
              </p>
            </div>
            <span className="savings-trend-period">
              {fechaAnio || "Histórico disponible"}
            </span>
          </header>

          <div className="savings-trend-grid">
            {monedasDashboard.map((moneda) => {
              const tendencia = tendenciasPorMoneda[moneda];
              if (!tendencia?.tieneDatos) return null;
              const promedio = tendencia.ultimoPromedio;

              return (
                <article className="savings-trend-currency" key={moneda}>
                  <header>
                    <div>
                      <span>{moneda}</span>
                      <strong>
                        {promedio < 0 ? "Tendencia de déficit" : "Tendencia de ahorro"}
                      </strong>
                    </div>
                    <div className={promedio < 0 ? "is-deficit" : "is-saving"}>
                      <small>AVG actual</small>
                      <strong>{formatearMonto(Math.abs(promedio), moneda)}</strong>
                    </div>
                  </header>
                  <div className="savings-trend-chart">
                    <Line
                      data={tendencia.chartData}
                      options={crearOpcionesGraficaTendencia(moneda)}
                    />
                  </div>
                </article>
              );
            })}

            {!monedasDashboard.some(
              (moneda) => tendenciasPorMoneda[moneda]?.tieneDatos,
            ) && (
              <p className="savings-trend-empty">
                Todavía no hay meses con movimientos creados para dibujar la tendencia.
              </p>
            )}
          </div>

          <footer className="savings-trend-note">
            <span />
            <p>
              Cero separa ahorro de déficit: AVG positivo indica que las entradas
              superan las salidas; AVG negativo indica lo contrario. Las transferencias
              propias conservan el mismo tratamiento neutral del resto del dashboard.
            </p>
          </footer>
        </section>
      )}

      {pendientesTotales > 0 && (
        <MovimientosPendientesDashboard
          movimientos={movimientosPendientesFiltrados}
          cuentas={cuentas}
          mostrarCuenta={cuentaSeleccionada === "todas"}
        />
      )}

      {esCuentaCredito && disponibleOperativoTarjeta && (
        <section
          id="dashboard-conciliacion"
          className="credit-operational-reconciliation page-scroll-section"
        >
          <header>
            <div>
              <span>Conciliación del límite</span>
              <h2>Disponible operativo estimado</h2>
            </div>
            <strong>
              {disponibleOperativoTarjeta.disponible === null
                ? (cotizacionUi.error
                  ? "Cotización no disponible"
                  : "Consultando cotización...")
                : formatearMonto(
                  disponibleOperativoTarjeta.disponible,
                  disponibleOperativoTarjeta.moneda,
                )}
            </strong>
          </header>
          <div className="credit-operational-formula">
            <div>
              <span>Límite</span>
              <strong>
                {formatearMonto(
                  disponibleOperativoTarjeta.limite,
                  disponibleOperativoTarjeta.moneda,
                )}
              </strong>
            </div>
            <div>
              <span>
                {disponibleOperativoTarjeta.saldoFinal <= 0
                  ? "Saldo a favor"
                  : "Deuda del cierre"}
              </span>
              <strong>
                {formatearMonto(
                  Math.abs(disponibleOperativoTarjeta.saldoFinal),
                  disponibleOperativoTarjeta.moneda,
                )}
              </strong>
            </div>
            <div>
              <span>Cuotas futuras</span>
              <strong>
                -{formatearMonto(
                  disponibleOperativoTarjeta.cuotasFuturas,
                  disponibleOperativoTarjeta.moneda,
                )}
              </strong>
            </div>
            {disponibleOperativoTarjeta.ajustesMoneda.map((ajuste) => (
              <div key={ajuste.moneda}>
                <span>Ajuste por saldo {ajuste.moneda}</span>
                <strong>
                  {ajuste.ajuste >= 0 ? "+" : ""}
                  {formatearMonto(
                    ajuste.ajuste,
                    disponibleOperativoTarjeta.moneda,
                  )}
                </strong>
              </div>
            ))}
          </div>
          <p>
            Se toma el último cierre, se descuentan las cuotas todavía no
            facturadas y, cuando el límite es compartido, se convierten los
            saldos de otras monedas con la referencia BCU disponible.
          </p>
        </section>
      )}

      {!esCuentaCredito && (
        <RegistroSubcategorias
          registros={registroGastosSubcategorias}
          mostrarCuentas={cuentaSeleccionada === "todas"}
        />
      )}

      <section
        id="dashboard-comparaciones"
        className="monthly-comparison-card monthly-comparisons-card page-scroll-section"
      >
        <header className="monthly-comparison-header">
          <div>
            <h2>Comparaciones</h2>
            <p>
              Cada mes reúne UYU, USD y UI en ese orden. Los importes y las
              escalas permanecen separados por moneda.
            </p>
          </div>
          <button
            type="button"
            className="monthly-comparison-toggle"
            onClick={alternarComparacion}
            aria-expanded={!comparacionesContraidas}
            aria-controls="comparaciones-mensuales-dashboard"
            aria-label={
              comparacionesContraidas
                ? "Desplegar comparaciones"
                : "Contraer comparaciones"
            }
            title={
              comparacionesContraidas
                ? "Desplegar comparaciones"
                : "Contraer comparaciones"
            }
          >
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              className={comparacionesContraidas ? "is-collapsed" : ""}
            >
              <path d="M5.5 7.5 10 12l4.5-4.5" />
            </svg>
          </button>
        </header>

        <div
          id="comparaciones-mensuales-dashboard"
          hidden={comparacionesContraidas}
        >
          <div className="monthly-combined-legend">
            <div className="dashboard-legend" aria-label="Leyenda">
              <span>
                <i className="banking-dot" />
                {esCuentaCredito
                  ? "Consumos"
                  : "Ingresos externos"}
              </span>
              <span>
                <i className="real-dot" />
                {esCuentaCredito
                  ? "Pagos y reintegros"
                  : "Gastos externos"}
              </span>
            </div>
          </div>

          <div className="monthly-periods-list">
            {meses.map((claveMes, indiceMes) => {
              const cantidadMovimientos = monedasDashboard.reduce(
                (total, moneda) =>
                  total
                  + (datosMensualesPorMoneda[moneda][indiceMes]?.cantidad || 0),
                0,
              );
              const ahorrosMes = monedasDashboard
                .map((moneda) => ({
                  moneda,
                  resumen: ahorroPorMes.get(claveMes)?.[moneda],
                }))
                .filter(({ resumen }) => numeroFinito(resumen?.cantidad) > 0);

              return (
                <article className="monthly-period-group" key={claveMes}>
                  <header className="monthly-period-header">
                    <strong>{formatearMes(claveMes)}</strong>
                    <div className="monthly-period-meta">
                      <span>{cantidadMovimientos} movimientos</span>
                      {!esCuentaCredito && ahorrosMes.map(({ moneda, resumen }) => {
                        const resultado = numeroFinito(resumen.resultadoExterno);
                        const etiqueta = resultado < 0
                          ? "Déficit"
                          : resultado > 0
                            ? "Ahorro"
                            : "Sin diferencia";
                        return (
                          <small
                            key={moneda}
                            className={
                              resultado < 0
                                ? "monthly-saving-negative"
                                : "monthly-saving-positive"
                            }
                          >
                            {etiqueta}: {formatearMonto(Math.abs(resultado), moneda)}
                          </small>
                        );
                      })}
                    </div>
                  </header>

                  <div className="monthly-period-currencies">
                    {monedasDashboard.map((moneda) => {
                      const mes = datosMensualesPorMoneda[moneda][indiceMes];
                      const ahorroMes = ahorroPorMes.get(claveMes)?.[moneda];
                      const primerMonto = esCuentaCredito
                        ? mes.montoBancario
                        : numeroFinito(ahorroMes?.ingresosExternos);
                      const segundoMonto = esCuentaCredito
                        ? mes.pagosTarjeta
                        : numeroFinito(ahorroMes?.egresosExternos);
                      const resultadoTarjeta = mes.saldoTarjeta;
                      const resultadoTarjetaPositivo = resultadoTarjeta < 0;
                      const tarjetaSinVariacion = resultadoTarjeta === 0;
                      const etiquetaResultadoTarjeta = tarjetaSinVariacion
                        ? "Sin variación"
                        : resultadoTarjetaPositivo
                          ? "Redujo deuda"
                          : "Aumentó deuda";
                      const maximoBarras = maximosComparacionPorMoneda[moneda];

                      return (
                        <section
                          className="monthly-currency-comparison"
                          key={`${claveMes}-${moneda}`}
                        >
                          <div className="monthly-currency-summary">
                            <strong>{moneda}</strong>
                            <span>{mes.cantidad} movimientos</span>
                            {esCuentaCredito ? (
                              <small
                                className={
                                  resultadoTarjetaPositivo || tarjetaSinVariacion
                                    ? "monthly-saving-positive"
                                    : "monthly-saving-negative"
                                }
                              >
                                {etiquetaResultadoTarjeta}: {formatearMonto(
                                  Math.abs(resultadoTarjeta),
                                  moneda,
                                )}
                              </small>
                            ) : (
                              <small className="monthly-budget-context">
                                Gasto real {formatearMonto(mes.montoReal, moneda)}
                              </small>
                            )}
                          </div>

                          <div className="monthly-bars">
                            <div className="monthly-bar-line">
                              <span className="monthly-bar-name">
                                {esCuentaCredito ? "Consumos" : "Ingresos externos"}
                              </span>
                              <span className="monthly-bar-amount">
                                <strong>
                                  {formatearMonto(primerMonto, moneda)}
                                </strong>
                                {moneda === "UI" && (
                                  <EquivalenciaMontoUi
                                    monto={primerMonto}
                                    cotizacion={cotizacionUi.cotizacion}
                                  />
                                )}
                              </span>
                              <div className="monthly-bar-track">
                                <span
                                  className="monthly-bar-fill monthly-bar-banking"
                                  style={{
                                    width: `${Math.max(
                                      0,
                                      (primerMonto / maximoBarras) * 100,
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>

                            <div className="monthly-bar-line">
                              <span className="monthly-bar-name">
                                {esCuentaCredito ? "Pagos" : "Gastos externos"}
                              </span>
                              <span className="monthly-bar-amount">
                                <strong>
                                  {formatearMonto(segundoMonto, moneda)}
                                </strong>
                                {moneda === "UI" && (
                                  <EquivalenciaMontoUi
                                    monto={segundoMonto}
                                    cotizacion={cotizacionUi.cotizacion}
                                  />
                                )}
                              </span>
                              <div className="monthly-bar-track">
                                <span
                                  className="monthly-bar-fill monthly-bar-real"
                                  style={{
                                    width: `${Math.max(
                                      0,
                                      (segundoMonto / maximoBarras) * 100,
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </section>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {esCuentaCredito && (
        <section
          id="dashboard-categorias"
          className="monthly-comparison-card credit-category-breakdown page-scroll-section"
        >
          <header className="monthly-comparison-header">
            <div>
              <h2>Consumos por categoría y subcategoría</h2>
              <p>
                Usa únicamente el monto bancario de compras, cuotas y
                reintegros. Los pagos de la tarjeta no se reparten como gasto.
              </p>
            </div>
            <button
              type="button"
              className="monthly-comparison-toggle"
              onClick={() => setPanelCategoriasContraido((actual) => !actual)}
              aria-expanded={!panelCategoriasContraido}
              aria-controls="dashboard-categorias-tarjeta"
              aria-label={
                panelCategoriasContraido
                  ? "Desplegar categorías de tarjeta"
                  : "Contraer categorías de tarjeta"
              }
              title={
                panelCategoriasContraido
                  ? "Desplegar categorías"
                  : "Contraer categorías"
              }
            >
              <svg
                viewBox="0 0 20 20"
                aria-hidden="true"
                className={panelCategoriasContraido ? "is-collapsed" : ""}
              >
                <path d="M5.5 7.5 10 12l4.5-4.5" />
              </svg>
            </button>
          </header>

          <div
            id="dashboard-categorias-tarjeta"
            className="credit-category-breakdown-content"
            hidden={panelCategoriasContraido}
          >
            {desgloseCategoriasTarjeta.length === 0 ? (
              <p className="credit-dashboard-summary-empty-row">
                No hay consumos creados y categorizados en este período.
              </p>
            ) : (
              <div className="credit-dashboard-movements-table">
                <table>
                  <thead>
                    <tr>
                      <th>Categoría</th>
                      <th>Subcategoría</th>
                      {monedasDashboard.map((moneda) => (
                        <th key={moneda}>{moneda}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {desgloseCategoriasTarjeta.map((fila) => (
                      <tr key={`${fila.categoria}-${fila.subcategoria}`}>
                        <td>{fila.categoria}</td>
                        <td>{fila.subcategoria}</td>
                        {monedasDashboard.map((moneda) => (
                          <td key={moneda}>
                            {formatearMonto(fila.montos[moneda], moneda)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {esCuentaCredito && (
        <section
          id="dashboard-resumenes"
          className="monthly-comparison-card credit-dashboard-summaries page-scroll-section"
        >
          <header className="monthly-comparison-header">
            <div>
              <h2>Resúmenes del período</h2>
              <p>
                Se agrupan por fecha de cierre. Las compras mantienen su fecha
                original en la comparación mensual.
              </p>
            </div>
            <button
              type="button"
              className="monthly-comparison-toggle"
              onClick={() => setPanelResumenesContraido((actual) => !actual)}
              aria-expanded={!panelResumenesContraido}
              aria-controls="dashboard-resumenes-tarjeta"
              aria-label={
                panelResumenesContraido
                  ? "Desplegar resúmenes de tarjeta"
                  : "Contraer resúmenes de tarjeta"
              }
              title={
                panelResumenesContraido
                  ? "Desplegar resúmenes"
                  : "Contraer resúmenes"
              }
            >
              <svg
                viewBox="0 0 20 20"
                aria-hidden="true"
                className={panelResumenesContraido ? "is-collapsed" : ""}
              >
                <path d="M5.5 7.5 10 12l4.5-4.5" />
              </svg>
            </button>
          </header>

          <div
            id="dashboard-resumenes-tarjeta"
            className="credit-dashboard-summary-list"
            hidden={panelResumenesContraido}
          >
            {resumenesFiltrados.length === 0 ? (
              <div className="credit-dashboard-summary-empty">
                <strong>No hay resúmenes con cierre en este período.</strong>
                <span>
                  Las compras pueden igualmente aparecer arriba según su fecha.
                </span>
              </div>
            ) : (
              resumenesFiltrados.map((resumen) => {
                const resumenContraido = Boolean(
                  resumenesContraidos[resumen._id],
                );
                const resumenContenidoId = `dashboard-resumen-${resumen._id}`;
                const movimientos = gastosPorResumen.get(resumen._id) || [];
                const monedasResumen = monedasDashboard.filter(
                  (moneda) => resumen.totales?.[moneda],
                );

                return (
                  <article
                    className="credit-summary-card credit-dashboard-summary-card"
                    key={resumen._id}
                  >
                    <header className="credit-summary-card-header">
                      <div>
                        <p className="eyebrow">Resumen</p>
                        <h3>
                          {resumen.periodo
                            || `Cierre ${formatearFecha(resumen.cierre)}`}
                        </h3>
                        <p>
                          Cierre: {formatearFecha(resumen.cierre)}
                          {" · "}
                          Vencimiento: {formatearFecha(resumen.vencimiento)}
                        </p>
                      </div>
                      <div className="credit-dashboard-summary-header-actions">
                        <span className="credit-summary-count">
                          {cantidadMovimientosResumen(resumen.totales)} movimientos
                        </span>
                        <button
                          type="button"
                          className="monthly-comparison-toggle"
                          onClick={() => alternarResumen(resumen._id)}
                          aria-expanded={!resumenContraido}
                          aria-controls={resumenContenidoId}
                          aria-label={
                            resumenContraido
                              ? `Desplegar resumen ${resumen.periodo || ""}`
                              : `Contraer resumen ${resumen.periodo || ""}`
                          }
                          title={
                            resumenContraido
                              ? "Desplegar resumen"
                              : "Contraer resumen"
                          }
                        >
                          <svg
                            viewBox="0 0 20 20"
                            aria-hidden="true"
                            className={resumenContraido ? "is-collapsed" : ""}
                          >
                            <path d="M5.5 7.5 10 12l4.5-4.5" />
                          </svg>
                        </button>
                      </div>
                    </header>

                    <div
                      id={resumenContenidoId}
                      className="credit-dashboard-summary-content"
                      hidden={resumenContraido}
                    >
                      <div className="credit-summary-currencies">
                        {monedasResumen.map((moneda) => {
                          const total = resumen.totales[moneda];
                          return (
                            <section
                              className="credit-summary-currency"
                              key={moneda}
                            >
                              <div className="credit-summary-currency-title">
                                <strong>{moneda}</strong>
                                <span>{total.porcentajeUsado}% utilizado</span>
                              </div>
                              <div className="credit-summary-amounts">
                                <div>
                                  <span>Límite</span>
                                  <strong>
                                    {total.limite === null
                                      ? "No informado"
                                      : formatearMonto(total.limite, moneda)}
                                  </strong>
                                </div>
                                <div>
                                  <span>Consumos</span>
                                  <strong>
                                    {formatearMonto(total.consumos, moneda)}
                                  </strong>
                                </div>
                                <div>
                                  <span>Pagos y reintegros</span>
                                  <strong>
                                    {formatearMonto(
                                      total.pagosYReintegros,
                                      moneda,
                                    )}
                                  </strong>
                                </div>
                                <div>
                                  <span>Deuda del resumen</span>
                                  <strong className="credit-summary-debt">
                                    {formatearMonto(total.deuda, moneda)}
                                  </strong>
                                </div>
                                <div>
                                  <span>Cuotas futuras</span>
                                  <strong>
                                    {formatearMonto(
                                      total.cuotasFuturas,
                                      moneda,
                                    )}
                                  </strong>
                                </div>
                                <div>
                                  <span>
                                    {total.excesoLimite > 0
                                      ? "Exceso del límite"
                                      : "Disponible operativo"}
                                  </span>
                                  <strong
                                    className={
                                      total.excesoLimite > 0
                                        ? "credit-summary-debt"
                                        : "credit-summary-available"
                                    }
                                  >
                                    {formatearMonto(
                                      total.excesoLimite > 0
                                        ? total.excesoLimite
                                        : total.disponible,
                                      moneda,
                                    )}
                                  </strong>
                                </div>
                              </div>
                              <div
                                className="credit-summary-progress"
                                aria-label={`${total.porcentajeUsado}% del límite utilizado`}
                              >
                                <span
                                  style={{
                                    width: `${total.porcentajeBarra ?? Math.min(100, total.porcentajeUsado)}%`,
                                  }}
                                />
                              </div>
                            </section>
                          );
                        })}
                      </div>

                      <PlanesCuotasTarjeta
                        planes={resumen.planesCuotas || []}
                        compacto
                      />

                      <div className="credit-dashboard-movements">
                        <div className="credit-dashboard-movements-header">
                          <div>
                            <strong>Movimientos del resumen</strong>
                            <span>
                              {cantidadPendientesResumen(resumen.totales)}
                              {" "}
                              pendientes
                            </span>
                          </div>
                          <Link
                            className="secondary-link"
                            to={`/cuentas/${cuentaActual._id}/resumenes/${resumen._id}/gastos`}
                          >
                            Abrir desglose
                          </Link>
                        </div>

                        {movimientos.length === 0 ? (
                          <p className="credit-dashboard-summary-empty-row">
                            No hay movimientos para mostrar.
                          </p>
                        ) : (
                          <div className="credit-dashboard-movements-table">
                            <table>
                              <thead>
                                <tr>
                                  <th>Fecha</th>
                                  <th>Detalle</th>
                                  <th>Tipo</th>
                                  <th>Bancario</th>
                                  <th>Categoría</th>
                                  <th>Subcategoría</th>
                                  <th>Estado</th>
                                </tr>
                              </thead>
                              <tbody>
                                {movimientos.map((movimiento) => {
                                  const moneda = obtenerMonedaMovimiento(
                                    cuentaActual,
                                    movimiento.moneda,
                                  );
                                  return (
                                    <tr key={movimiento._id}>
                                      <td>{formatearFecha(movimiento.fecha)}</td>
                                      <td title={movimiento.detalle}>
                                        {movimiento.detalle}
                                      </td>
                                      <td>
                                        {movimiento.tipoMovimiento || "manual"}
                                      </td>
                                      <td>
                                        {formatearMonto(
                                          movimiento.montoBancario,
                                          moneda,
                                        )}
                                      </td>
                                      <td>
                                        {movimiento.categoriaId
                                          ?.nombreCategoria || "Sin categoría"}
                                      </td>
                                      <td>
                                        {movimiento.subcategoriaId
                                          ?.nombreSubcategoria || "Sin subcategoría"}
                                      </td>
                                      <td>{movimiento.estado}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>
      )}

      <aside className="dashboard-savings-note">
        <span className="dashboard-savings-icon">$</span>
        <div>
          <h3>
            {esCuentaCredito
              ? "¿Cómo se interpreta la tarjeta?"
              : "¿Cómo se calcula el ahorro total?"}
          </h3>
          {esCuentaCredito ? (
            <p>
              La tarjeta conserva únicamente el flujo bancario: compras y
              cuotas aumentan la deuda; pagos y reintegros la reducen. El
              impacto económico se registra una sola vez en la cuenta
              bancaria desde la que pagás la tarjeta. El vínculo sirve para
              conciliar ambos movimientos, no para anular ese pago. Las
              cuotas futuras reducen el límite operativo hasta que cada plan
              llega a su última cuota.
            </p>
          ) : (
            <p>
              El ahorro de cada cuenta es la suma de sus entradas menos todas
              sus salidas bancarias del período. Por eso una transferencia
              recibida aumenta esa cuenta y una transferencia enviada la reduce.
              Al consolidar todas las cuentas, los movimientos propios son
              neutrales para evitar contar dos veces el mismo dinero. Los saldos
              anteriores del Excel no se consideran ingresos del mes.
            </p>
          )}
        </div>
      </aside>
    </section>
  );
}

export default DashboardPage;
