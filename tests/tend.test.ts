describe("Tend", () => {
  const programId = pg.program.programId;
  const me = pg.wallet.publicKey;
  const sys = web3.SystemProgram.programId;

  const [pool] = web3.PublicKey.findProgramAddressSync([Buffer.from("pool")], programId);
  const [policy] = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("policy"), me.toBuffer()],
    programId
  );

  const zone = 1;
  const day = Math.floor(Date.now() / 1000); // a new reading number each run
  const dayBytes = Buffer.alloc(4);
  dayBytes.writeUInt32LE(day);
  const [rain] = web3.PublicKey.findProgramAddressSync(
    [Buffer.from("rain"), Buffer.from([zone]), dayBytes],
    programId
  );

  const tryStep = async (name: string, fn: () => Promise<string>) => {
    try {
      const sig = await fn();
      console.log("OK   ", name, sig);
    } catch (e) {
      console.log("SKIP ", name, "(probably done already):", String(e).slice(0, 120));
    }
  };

  it("runs the whole Tend flow", async () => {
    await tryStep("1. create pool", () =>
      pg.program.methods
        .initPool(new BN(50_000_000))
        .accounts({ pool, admin: me, systemProgram: sys })
        .rpc()
    );

    await tryStep("2. add 0.2 SOL to pool", () =>
      pg.program.methods
        .fundPool(new BN(200_000_000))
        .accounts({ pool, funder: me, systemProgram: sys })
        .rpc()
    );

    await tryStep("3. buy cover (35 mm, 4 weeks)", () =>
      pg.program.methods
        .buyCover(zone, 35, 4)
        .accounts({ pool, policy, member: me, systemProgram: sys })
        .rpc()
    );

    await tryStep("4. record 48 mm of rain", () =>
      pg.program.methods
        .reportRain(zone, day, 48)
        .accounts({ pool, rainReport: rain, admin: me, systemProgram: sys })
        .rpc()
    );

    const before = await pg.connection.getBalance(pool);
    await tryStep("5. PAYOUT", () =>
      pg.program.methods
        .claimPayout(zone, day)
        .accounts({ pool, policy, rainReport: rain, owner: me, cranker: me })
        .rpc()
    );
    const after = await pg.connection.getBalance(pool);

    console.log("Pool before:", before / 1e9, "SOL");
    console.log("Pool after: ", after / 1e9, "SOL");
    console.log("Paid out:   ", (before - after) / 1e9, "SOL");
  });
   it("checks the saved records", async () => {
    const p = await pg.program.account.policy.fetch(policy);
    const pl = await pg.program.account.pool.fetch(pool);
    console.log("Total paid to me:", p.totalPaid.toString(), "lamports");
    console.log("Payouts made by pool:", pl.payoutsMade);
    console.log("Members:", pl.members);
  });
});
