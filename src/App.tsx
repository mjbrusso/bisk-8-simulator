import Header from "./components/Header/Header";
import Memory from "./pages/Memory";
import { useCallback, useEffect, useRef, useState } from "react";
import RegisterFile from "./models/registerFile";
import InstructionSet from "./models/instructionSet";
import { searchAddress, searchInstruction } from "./services/operations";
import Simulation from "./pages/Simulation";
import toolbarStyles from "./components/Toolbar/Toolbar.module.css";
import MemoryModel from "./models/memory";
import ISA from "./pages/ISA";
import AboutDialog from "./components/AboutDialog/AboutDialog";
import memoryImageService, {
  InvalidMemoryImageError,
} from "./services/memoryImageService";

enum Phase {
  searchInstruction,
  searchAddress,
  executeInstruction,
}

type ExecutionStatus = "idle" | "running" | "pausing" | "paused" | "halted";

let phase: Phase = Phase.searchInstruction;
let cicle: number = 0;
let inMiddleInst: boolean = false;
let unsavedChanges: boolean = false;

// Variáveis com uso mais frequente que renderização
let currentMemory = new MemoryModel();
let currentRunning = false;
let currentPauseRequested = false;
let currentClock = 4;
let currentIOBegin = 0xf0;
let currentIOEnd = 0xff;

let port: SerialPort | null = null;
let reader: ReadableStreamDefaultReader<string> | null = null;
let writer: WritableStreamDefaultWriter<string> | null = null;

function App() {
  const [darkMode, setDarkMode] = useState(
    () => localStorage.getItem("bisk8-theme") === "dark"
  );
  const [registers, setRegisters] = useState<RegisterFile>(new RegisterFile());
  const [memory, setMemory] = useState<MemoryModel>(new MemoryModel());
  const [manualMemoryModified, setManualMemoryModified] = useState(false);
  const [highlightInstructionRegister, setHighlightInstructionRegister] =
    useState(false);
  const [rtl, setRtl] = useState<string[]>([]);
  const [executionStatus, setExecutionStatus] =
    useState<ExecutionStatus>("idle");
  const [clock, setClock] = useState(4);
  const [clockMenuOpen, setClockMenuOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [IOBegin, setIOBegin] = useState<number>(0xf0);
  const [IOEnd, setIOEnd] = useState<number>(0xff);
  const [aboutOpen, setAboutOpen] = useState(false);
  const clockMenuRef = useRef<HTMLDivElement>(null);
  const initialProgramMemory = useRef<MemoryModel | null>(null);
  const initialProgramMemoryWasModified = useRef(false);
  const memoryEditedWhilePaused = useRef(false);
  const isa = new InstructionSet();
  const executionIsActive =
    executionStatus === "running" || executionStatus === "pausing";
  const memoryEditingDisabled = executionIsActive || inMiddleInst;

  useEffect(() => {
    if (!clockMenuOpen) return;

    function closeOnOutsideClick(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !clockMenuRef.current?.contains(event.target)
      ) {
        setClockMenuOpen(false);
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setClockMenuOpen(false);
    }

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [clockMenuOpen]);

  function isCPUHalted(): boolean {
    if (registers.registers["Halted"].value === 1) {
      alert(
        "🔴 Halted!\nNão é possível continuar após HLT.\n\nUse Reiniciar programa para restaurar o estado anterior à execução ou Limpar para apagar a memória."
      );
      return true;
    }

    return false;
  }

  function runCycleByCycle() {
    if (currentRunning || isCPUHalted()) {
      return;
    }

    if (!initialProgramMemory.current) {
      initialProgramMemory.current = currentMemory.clone();
      initialProgramMemoryWasModified.current = manualMemoryModified;
    }

    const wasPaused = executionStatus === "paused";
    setHighlightInstructionRegister(true);
    const newRegisters = registers.clone();
    const newRtl: string[] = [...rtl];
    inMiddleInst = true;

    if (phase === Phase.searchInstruction) {
      const length = searchInstruction.length;
      if (cicle == 0) newRtl.push("#Busca do opcode");

      newRtl.push(searchInstruction[cicle](newRegisters, currentMemory));

      // Testa se terminou fase
      if (cicle === length - 1) {
        // Determina instrução para saber se precisa buscar endereço
        const instruction =
          isa.instructions[newRegisters.registers["IR"].value];

        cicle = 0;
        if (instruction.requiresAddress) {
          phase = Phase.searchAddress;
        } else {
          phase = Phase.executeInstruction;
        }
      } else {
        cicle++;
      }
    } else if (phase === Phase.searchAddress) {
      const length = searchAddress.length;
      if (cicle == 0) newRtl.push("#Busca do operando");

      newRtl.push(searchAddress[cicle](newRegisters, currentMemory));

      // Testa se terminou fase
      if (cicle === length - 1) {
        cicle = 0;
        phase = Phase.executeInstruction;
      } else {
        cicle++;
      }
    } else {
      const instruction = isa.instructions[newRegisters.registers["IR"].value];

      const length = instruction.operation.length;

      if (cicle == 0) newRtl.push("#Execução da instrução");

      newRtl.push(instruction.operation[cicle](newRegisters, currentMemory));

      // Testa se terminou fase
      if (cicle === length - 1) {
        cicle = 0;
        phase = Phase.searchInstruction;
        inMiddleInst = false;
      } else {
        cicle++;
      }
    }

    // Atualiza estado para refletir na interface
    setRegisters(newRegisters);
    setMemory(currentMemory);
    setRtl(newRtl);

    if (newRegisters.registers["Halted"].value === 1) {
      setExecutionStatus("halted");
    } else if (wasPaused) {
      setExecutionStatus("paused");
    }
  }

  function runInstByInst() {
    if (currentRunning || inMiddleInst || isCPUHalted()) {
      return;
    }

    if (!initialProgramMemory.current) {
      initialProgramMemory.current = currentMemory.clone();
      initialProgramMemoryWasModified.current = manualMemoryModified;
    }

    const wasPaused = executionStatus === "paused";
    setHighlightInstructionRegister(false);
    const newRegisters = registers.clone();
    const newRtl: string[] = [...rtl];

    runInstruction(newRegisters, currentMemory, newRtl);

    // Atualiza estado para refletir na interface
    setRegisters(newRegisters);
    setMemory(currentMemory);
    setRtl(newRtl);

    if (newRegisters.registers["Halted"].value === 1) {
      setExecutionStatus("halted");
    } else if (wasPaused) {
      setExecutionStatus("paused");
    }
  }

  function requestPause() {
    if (!currentRunning || currentPauseRequested) return;

    currentPauseRequested = true;
    setExecutionStatus("pausing");
  }

  async function runAll() {
    if (currentRunning || inMiddleInst || isCPUHalted()) {
      return;
    }

    if (!initialProgramMemory.current) {
      initialProgramMemory.current = currentMemory.clone();
      initialProgramMemoryWasModified.current = manualMemoryModified;
    }

    const newRegisters = registers.clone();
    const newRtl: string[] = [...rtl];
    setHighlightInstructionRegister(false);

    currentRunning = true;
    currentPauseRequested = false;
    setExecutionStatus("running");

    try {
      while (currentRunning) {
        const instructionSteps = runInstructionSteps(
          newRegisters,
          currentMemory
        );
        let step = instructionSteps.next();
        let cycleStartTime = performance.now();

        while (!step.done) {
          newRtl.push(step.value.log);

          if (step.value.isClockCycle) {
            const elapsedTime = performance.now() - cycleStartTime;

            setRegisters(newRegisters);
            setMemory(currentMemory);
            // Mostra apenas 100 últimos passos
            setRtl(newRtl.slice(-100));

            const clockPeriod = 1000 / currentClock;
            await new Promise((resolve) =>
              setTimeout(resolve, Math.max(0, clockPeriod - elapsedTime))
            );
          }

          cycleStartTime = performance.now();
          step = instructionSteps.next();
        }

        if (newRegisters.registers["Halted"].value === 1) break;
        if (currentPauseRequested) break;
      }
    } finally {
      currentRunning = false;
      if (newRegisters.registers["Halted"].value === 1) {
        setExecutionStatus("halted");
      } else if (currentPauseRequested) {
        setExecutionStatus("paused");
      } else {
        setExecutionStatus("idle");
      }
      currentPauseRequested = false;
    }
  }

  function* runInstructionSteps(
    newRegisters: RegisterFile,
    newMemory: MemoryModel
  ) {
    yield { log: "#Busca do opcode", isClockCycle: false };
    for (const cycle of searchInstruction) {
      yield { log: cycle(newRegisters, newMemory), isClockCycle: true };
    }

    const instruction = isa.instructions[newRegisters.registers["IR"].value];

    if (instruction.requiresAddress) {
      yield { log: "#Busca do endereço", isClockCycle: false };
      for (const cycle of searchAddress) {
        yield { log: cycle(newRegisters, newMemory), isClockCycle: true };
      }
    }

    yield { log: "#Execução da instrução", isClockCycle: false };
    for (const cycle of instruction.operation) {
      yield { log: cycle(newRegisters, newMemory), isClockCycle: true };
    }
  }

  function runInstruction(
    newRegisters: RegisterFile,
    newMemory: MemoryModel,
    newRtl: string[]
  ) {
    for (const step of runInstructionSteps(newRegisters, newMemory)) {
      newRtl.push(step.log);
    }
  }

  const resetExecutionState = useCallback(() => {
    phase = Phase.searchInstruction;
    cicle = 0;
    inMiddleInst = false;
    currentRunning = false;
    currentPauseRequested = false;
    memoryEditedWhilePaused.current = false;
    setExecutionStatus("idle");
    setHighlightInstructionRegister(false);
    setRegisters(new RegisterFile());
    setRtl([]);
  }, []);

  function clear() {
    if (currentRunning) return;

    memoryImageService.clearFileHandle();
    setManualMemoryModified(false);
    currentMemory.clear();
    setMemory(currentMemory);
    initialProgramMemory.current = currentMemory.clone();
    initialProgramMemoryWasModified.current = false;
    resetExecutionState();
  }

  function getCurrentDateTime() {
    const now = new Date();

    const day = String(now.getDate()).padStart(2, "0");
    const month = String(now.getMonth() + 1).padStart(2, "0"); // Months are zero-based
    const year = now.getFullYear();

    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");

    return `${day}-${month}-${year} ${hours}-${minutes}`;
  }

  async function save() {
    await memoryImageService.save(
      memory,
      "Bisk-8 Memory " + getCurrentDateTime() + ".b8"
    );
    setManualMemoryModified(false);
    unsavedChanges = false;
  }

  async function copyMemory() {
    try {
      await memoryImageService.copy(memory);
    } catch (error) {
      alert("Não foi possível copiar a memória para a área de transferência.");
      console.error("Error copying memory to clipboard:", error);
    }
  }

  const confirmMemoryReplacement = useCallback(() => {
    if (
      manualMemoryModified &&
      !window.confirm(
        "Ao carregar uma imagem de memória, as modificações feitas na memória que não foram salvas serão perdidas.\nDeseja continuar?"
      )
    ) {
      return false;
    }

    return true;
  }, [manualMemoryModified]);

  async function uploadMemory() {
    if (currentRunning) return;
    if (!confirmMemoryReplacement()) return;

    try {
      const newMemory = await memoryImageService.upload();
      if (newMemory && !currentRunning) loadMemoryImage(newMemory);
    } catch (error) {
      if (error instanceof InvalidMemoryImageError) {
        alert("O arquivo não contém uma imagem de memória válida.");
      } else {
        alert("Ocorreu um erro ao fazer upload do arquivo!");
        console.error("Error uploading memory:", error);
      }
    }
  }

  function restartProgram() {
    if (currentRunning) return;

    if (!initialProgramMemory.current) {
      initialProgramMemory.current = currentMemory.clone();
      initialProgramMemoryWasModified.current = manualMemoryModified;
    }

    if (
      memoryEditedWhilePaused.current &&
      !window.confirm(
        "Reiniciar o programa descartará as alterações de memória feitas durante a pausa. Deseja continuar?"
      )
    ) {
      return;
    }

    currentMemory = initialProgramMemory.current.clone();
    setMemory(currentMemory);
    setManualMemoryModified(initialProgramMemoryWasModified.current);
    resetExecutionState();
  }

  async function openConnection() {
    if (port) {
      reader!.cancel();
      writer!.close();

      setTimeout(async () => {
        await port!.close();
        setConnected(false);
        port = null;
        writer = null;
        reader = null;
      }, 100);

      return;
    }
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 9600 });

      const textEncoder = new TextEncoderStream();
      textEncoder.readable.pipeTo(port.writable!);
      writer = textEncoder.writable.getWriter();

      const textDecoder = new TextDecoderStream();
      port.readable!.pipeTo(textDecoder.writable);
      reader = textDecoder.readable.getReader();

      setConnected(true);

      readSerialData();
    } catch (error) {
      if ((error as DOMException).name == "NotFoundError") return;

      setConnected(false);
      alert("Erro ao abrir conexão serial!");
      console.error("Error connecting to serial port:", error);
    }
  }

  async function readSerialData() {
    if (!reader) return;

    try {
      let buffer = "";

      while (port!.readable) {
        const { value, done } = await reader.read();
        if (done) {
          reader.releaseLock();
          break;
        }

        if (value) {
          buffer += value;

          let newlineIndex = buffer.indexOf("\n");
          while (newlineIndex !== -1 && port!.readable) {
            const message = buffer.slice(0, newlineIndex).trim();
            handleSerialRequest(message);
            buffer = buffer.slice(newlineIndex + 1);
            newlineIndex = buffer.indexOf("\n");
          }
        }
      }
    } catch (error) {
      setConnected(false);
      console.error("Error reading serial data:", error);
    }
  }

  function handleSerialRequest(message: string) {
    // Operação (0 read, 1 write) + endereço 8 bits hexa
    // + [valor 8 bits hexa] e \n no final

    // Regex para validar mensagem
    const regex = /^(0[\da-fA-F]{2}|1[\da-fA-F]{4})$/;

    if (regex.test(message)) {
      const data = message.split("");

      // Endereço para escrita ou leitura com offset do início de IO
      const operation = parseInt(data[0]);
      const address = currentIOBegin + parseInt(data[1] + data[2], 16);

      if (address < currentIOBegin || address > currentIOEnd) {
        console.error(`Endereço fora do intervalo de IO: ${address}!`);
        return;
      }

      // Escrita
      if (operation === 0x01 && data.length >= 4) {
        const value = parseInt(data[3] + data[4], 16);

        const newMemory = currentMemory.clone();
        newMemory.data[address] = value;

        setMemoryChange(newMemory);

        // console.log(`Write: Memory[${address}] = ${value}`);
      }
      // Leitura
      else if (operation === 0x00) {
        const valueToSend: number = currentMemory.data[address];
        sendDataToSerial(
          `${valueToSend.toString(16).padStart(2, "0").toUpperCase()}\n`
        );

        // console.log(`Read: Memory[${address}] = ${valueToSend}`);
      }
    } else {
      console.error(`Invalid message received: ${message}`);
    }
  }

  async function sendDataToSerial(data: string) {
    if (writer) {
      await writer.write(data);
    }
  }

  const setMemoryChange = useCallback((memory: MemoryModel) => {
    currentMemory = memory;
    setMemory(currentMemory);
  }, []);

  function handleManualMemoryChange(memory: MemoryModel) {
    setManualMemoryModified(true);

    if (executionStatus === "paused") {
      memoryEditedWhilePaused.current = true;
    } else {
      initialProgramMemory.current = memory.clone();
      initialProgramMemoryWasModified.current = true;
    }
  }

  const loadMemoryImage = useCallback((newMemory: MemoryModel) => {
    if (currentRunning) return;

    const loadedMemory = newMemory.clone();
    initialProgramMemory.current = loadedMemory.clone();
    initialProgramMemoryWasModified.current = false;
    setMemoryChange(loadedMemory);
    setManualMemoryModified(false);
    resetExecutionState();
  }, [resetExecutionState, setMemoryChange]);

  const pasteMemory = useCallback(async () => {
    if (currentRunning) return;
    if (!confirmMemoryReplacement()) return;

    try {
      const newMemory = await memoryImageService.paste();
      if (!currentRunning) loadMemoryImage(newMemory);
    } catch (error) {
      if (error instanceof InvalidMemoryImageError) {
        alert("A área de transferência não contém uma imagem de memória válida.");
      } else {
        alert("Não foi possível acessar a área de transferência.");
        console.error("Error pasting memory from clipboard:", error);
      }
    }
  }, [confirmMemoryReplacement, loadMemoryImage]);

  function toggleTheme() {
    setDarkMode((current) => {
      const next = !current;
      localStorage.setItem("bisk8-theme", next ? "dark" : "light");
      return next;
    });
  }

  // Avisa de saída sem salvar
  useEffect(() => {
    unsavedChanges = true;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (unsavedChanges) {
        event.preventDefault();
        return "Você tem certeza que deseja sair?";
      }
    };

    if (memory.data.some((value) => value !== 0))
      window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [memory]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target;
      const isEditable =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.matches("input, textarea, select"));

      if (
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "v" ||
        event.altKey ||
        event.shiftKey ||
        isEditable
      ) {
        return;
      }

      event.preventDefault();
      void pasteMemory();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pasteMemory]);

  const canExecuteAll =
    !executionIsActive && !inMiddleInst && executionStatus !== "halted";
  const canStepInstruction =
    !executionIsActive && !inMiddleInst && executionStatus !== "halted";
  const canStepCycle =
    !executionIsActive && executionStatus !== "halted";
  const runAllTitle =
    executionStatus === "paused"
      ? inMiddleInst
        ? "Conclua a instrução ciclo a ciclo para continuar"
        : "Continuar"
      : executionStatus === "halted"
        ? "Reinicie o programa para executar novamente"
        : inMiddleInst
          ? "Conclua a instrução ciclo a ciclo antes de executar tudo"
          : "Executar tudo";

  const toolbarActions = [
    {
      id: "memory-clear",
      align: "left" as const,
      element: (
        <button
          className={toolbarStyles.button}
          onClick={clear}
          disabled={executionIsActive}
          title="Limpar"
        >
          <span className="material-symbols-outlined">delete</span>
        </button>
      ),
    },
    {
      id: "memory-upload",
      align: "left" as const,
      element: (
        <button
          className={toolbarStyles.button}
          onClick={uploadMemory}
          disabled={executionIsActive}
          title="Abrir arquivo de memória"
        >
          <span className="material-symbols-outlined">upload_file</span>
        </button>
      ),
    },
    {
      id: "memory-save",
      align: "left" as const,
      element: (
        <button
          className={toolbarStyles.button}
          onClick={save}
          disabled={executionIsActive}
          title="Salvar memória"
        >
          <span className="material-symbols-outlined">save</span>
        </button>
      ),
    },
    {
      id: "memory-copy",
      align: "left" as const,
      element: (
        <button
          className={toolbarStyles.button}
          onClick={copyMemory}
          disabled={executionIsActive}
          title="Copiar memória para a área de transferência"
          aria-label="Copiar memória para a área de transferência"
        >
          <span className="material-symbols-outlined">content_copy</span>
        </button>
      ),
    },
    {
      id: "memory-execution-divider",
      align: "left" as const,
      element: <span className={toolbarStyles.groupDivider} aria-hidden="true" />,
    },
    {
      id: "program-restart",
      align: "left" as const,
      element: (
        <button
          className={toolbarStyles.button}
          onClick={restartProgram}
          disabled={executionIsActive}
          title="Reiniciar programa"
          aria-label="Reiniciar programa"
        >
          <span className="material-symbols-outlined">restart_alt</span>
        </button>
      ),
    },
    {
      id: "memory-run-all",
      align: "left" as const,
      element: executionIsActive ? (
        <button
          className={toolbarStyles.button}
          onClick={requestPause}
          disabled={executionStatus === "pausing"}
          title={
            executionStatus === "pausing"
              ? "Pausando após a instrução atual"
              : "Pausar após a instrução atual"
          }
          aria-label={
            executionStatus === "pausing"
              ? "Pausando após a instrução atual"
              : "Pausar após a instrução atual"
          }
        >
          <span className="material-symbols-outlined">pause</span>
        </button>
      ) : (
        <button
          className={toolbarStyles.button}
          onClick={runAll}
          disabled={!canExecuteAll}
          title={runAllTitle}
          aria-label={runAllTitle}
        >
          <span className="material-symbols-outlined">play_arrow</span>
        </button>
      ),
    },
    {
      id: "memory-step-over",
      align: "left" as const,
      element: (
        <button
          type="button"
          className={toolbarStyles.button}
          onClick={runInstByInst}
          disabled={!canStepInstruction}
          title={
            canStepInstruction
              ? "Executar instrução por instrução"
              : executionStatus === "halted"
                ? "Reinicie o programa para executar novamente"
                : "Conclua a instrução ciclo a ciclo antes de executar por instrução"
          }
        >
          <span className="material-symbols-outlined">step_over</span>
        </button>
      ),
    },
    {
      id: "memory-step-into",
      align: "left" as const,
      element: (
        <button
          className={toolbarStyles.button}
          onClick={runCycleByCycle}
          disabled={!canStepCycle}
          title={
            canStepCycle
              ? "Executar ciclo por ciclo"
              : "Reinicie o programa para executar novamente"
          }
        >
          <span className="material-symbols-outlined">step_into</span>
        </button>
      ),
    },
    {
      id: "simulation-clock",
      align: "left" as const,
      element: (
        <div className={toolbarStyles.dropdown} ref={clockMenuRef}>
          <button
            className={toolbarStyles.button}
            title="Alterar clock"
            aria-haspopup="menu"
            aria-expanded={clockMenuOpen}
            aria-controls="clock-options"
            onClick={() => setClockMenuOpen((open) => !open)}
          >
            <span className="material-symbols-outlined">schedule</span>
          </button>

          <div
            id="clock-options"
            className={`${toolbarStyles.dropdownContent} ${
              clockMenuOpen ? toolbarStyles.dropdownContentOpen : ""
            }`}
            role="menu"
          >
            {[32, 16, 8, 4, 2, 1, 0.5, 0.25].map(
              (option) => (
                <button
                  type="button"
                  role="menuitem"
                  key={option}
                  className={option == clock ? toolbarStyles.selected : ""}
                  onClick={() => {
                    setClock(option);
                    currentClock = option;
                    setClockMenuOpen(false);
                  }}
                >
                  {option >= 1000 ? (option / 1000).toLocaleString() : option}
                  <span> </span>
                  {option >= 1000 ? "KHz" : "Hz"}
                </button>
              )
            )}
          </div>
        </div>
      ),
    },
    {
      id: "app-controls-divider",
      align: "right" as const,
      element: <span className={toolbarStyles.groupDivider} aria-hidden="true" />,
    },
    {
      id: "theme-toggle",
      align: "right" as const,
      element: (
        <button
          className={toolbarStyles.button}
          onClick={toggleTheme}
          title={darkMode ? "Ativar modo claro" : "Ativar modo escuro"}
          aria-label={darkMode ? "Ativar modo claro" : "Ativar modo escuro"}
          aria-pressed={darkMode}
        >
          <span className="material-symbols-outlined">
            {darkMode ? "light_mode" : "dark_mode"}
          </span>
        </button>
      ),
    },
    {
      id: "about",
      align: "right" as const,
      element: (
        <button className={toolbarStyles.button} onClick={() => setAboutOpen(true)} title="Sobre">
          <span className="material-symbols-outlined">info</span>
        </button>
      ),
    },
  ];

  return (
    <div id="app" data-theme={darkMode ? "dark" : "light"}>
      <Header
        openConnection={"serial" in navigator ? openConnection : null}
        connected={connected}
        IOBegin={IOBegin}
        setIOBegin={(begin) => {
          setIOBegin(begin);
          currentIOBegin = begin;
        }}
        IOEnd={IOEnd}
        setIOEnd={(end) => {
          setIOEnd(end);
          currentIOEnd = end;
        }}
        toolbarActions={toolbarActions}
      />
      <main>
        <section>
          <Memory
            memory={memory}
            setMemory={setMemoryChange}
            file={registers}
            isInteractionDisabled={memoryEditingDisabled}
            onManualMemoryChange={handleManualMemoryChange}
          />
        </section>
        <section>
          <Simulation registers={registers} isa={isa} rtl={rtl} />
        </section>
        <section>
          <ISA
            isa={isa}
            field={
              highlightInstructionRegister
                ? registers.registers["IR"].value
                : memory.data[registers.registers["PC"].value]
            }
          />
        </section>
      </main>
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}

export default App;
