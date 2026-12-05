import MemoryModel from "../models/memory";
import RegisterFile from "../models/registerFile";
import MemoryTable from "../components/MemoryTable/MemoryTable";
import { useState } from "react";

interface MemoryProps {
  memory: MemoryModel;
  setMemory: (memory: MemoryModel) => void;
  file: RegisterFile;
  isInteractionDisabled: boolean;
  onManualMemoryChange: (memory: MemoryModel) => void;
}

function Memory({
  memory,
  setMemory,
  file,
  isInteractionDisabled,
  onManualMemoryChange,
}: MemoryProps) {
  const [currentField, setCurrentField] = useState<number | undefined>(
    undefined
  );

  return (
    <MemoryTable
      memory={memory}
      setMemory={setMemory}
      file={file}
      isInteractionDisabled={isInteractionDisabled}
      setCurrentField={setCurrentField}
      onManualMemoryChange={onManualMemoryChange}
    />
  );
}

export default Memory;
