export const MEMORY_WORD_BITS = 8;
export const MEMORY_WORD_MASK = (1 << MEMORY_WORD_BITS) - 1;

class Memory {
  data: number[];

  constructor(data: number[] = Array(256).fill(0b0)) {
    this.data = data;
  }

  clear() {
    this.data.fill(0b0);
  }

  clone(): Memory {
    const newMemory = new Memory();
    newMemory.data = [...this.data];
    return newMemory;
  }
}

export default Memory;
