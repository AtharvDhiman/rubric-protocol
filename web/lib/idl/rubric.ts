/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/rubric.json`.
 */
export type Rubric = {
  "address": "F2Uo5JUfGQtho8s9ZbwcpWBd8iJ4XvBqamUaqdjcrRxz",
  "metadata": {
    "name": "rubric",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Rubric - AI-judged escrow on Solana. Pay on proof, not on trust."
  },
  "instructions": [
    {
      "name": "createTask",
      "docs": [
        "Seal a rubric and fund its escrow. The poster signs."
      ],
      "discriminator": [
        194,
        80,
        6,
        180,
        232,
        127,
        48,
        171
      ],
      "accounts": [
        {
          "name": "creator",
          "docs": [
            "The poster. Signs, pays rent for the Task and escrow accounts, and is the",
            "source of the bounty."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "The singleton Config. Read-only here; we only need it to exist so that a",
            "task cannot be created against an uninitialized protocol.",
            "",
            "Re-derived from its seeds so a caller cannot pass a look-alike account."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "limits",
          "docs": [
            "The singleton Limits: the admin-set bounty cap and the pause switch.",
            "",
            "REQUIRED, and that is the point. If this account were optional, a poster",
            "could get around a lowered cap - or a pause - by simply leaving it out of",
            "the transaction, and the program would have nothing to compare against. As a",
            "required account, a client that omits it cannot create a task at all.",
            "",
            "Re-derived from its seeds with the stored bump, so it is provably the one",
            "account this program created. A look-alike carrying a huge cap or",
            "`paused = false` cannot be substituted: only this program can own an account",
            "at that address. Read-only here; only the admin's instructions write it."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  109,
                  105,
                  116,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "task",
          "docs": [
            "The Task PDA at seeds `[b\"task\", creator, task_id]`.",
            "",
            "`init` means this fails if the task already exists, so a task id can never",
            "be reused to overwrite a live escrow. Including `creator` in the seeds",
            "means two posters can both use `task_id = 1` without colliding, and no",
            "poster can squat on another's id. The address is derived by the program,",
            "so the caller cannot point this at an account they control."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "arg",
                "path": "taskId"
              }
            ]
          }
        },
        {
          "name": "mint",
          "docs": [
            "The SPL token the bounty is denominated in - USDC in production.",
            "",
            "`address = config.bounty_mint` pins it to the single mint this deployment",
            "was configured for. It is passed in rather than hardcoded so the same",
            "program works with devnet and mainnet USDC without a code change, but it",
            "is NOT free choice: without this constraint a poster could escrow a token",
            "they minted themselves, and the bounty cap - which is denominated in base",
            "units and assumes 6 decimals - would stop meaning what it says."
          ]
        },
        {
          "name": "creatorTokenAccount",
          "docs": [
            "The poster's own token account, which the bounty comes out of.",
            "",
            "The `associated_token::*` constraints require this to be exactly the",
            "canonical ATA for (creator, mint). That means we are provably debiting the",
            "signer's own account and not some third party's account they happened to",
            "pass in."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "escrow",
          "docs": [
            "THE ESCROW. An associated token account owned by the Task PDA.",
            "",
            "This is the most important constraint in the instruction. The address is",
            "DERIVED from (task, mint) - it is never accepted as an arbitrary account",
            "from the client. Without this, an attacker could pass their own token",
            "account as \"the escrow\", have the bounty deposited straight into their",
            "wallet, and leave the task looking funded.",
            "",
            "Its authority is the Task PDA, which has no private key. Only this program",
            "can move these tokens, and only through `submit_verdict` or",
            "`reclaim_expired`."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "task"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram",
          "docs": [
            "Anchor verifies these are the real SPL Token, Associated Token and System",
            "programs. Passing a counterfeit \"token program\" that fakes a transfer is a",
            "classic Solana attack; these three type checks close it."
          ],
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "taskId",
          "type": "u64"
        },
        {
          "name": "rubricHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "bountyAmount",
          "type": "u64"
        },
        {
          "name": "deadline",
          "type": "i64"
        }
      ]
    },
    {
      "name": "decideDispute",
      "discriminator": [
        67,
        202,
        230,
        141,
        182,
        152,
        203,
        229
      ],
      "accounts": [
        {
          "name": "reviewer",
          "docs": [
            "The appointed reviewer signs the precise outcome, submission hash and reasoning hash."
          ],
          "signer": true,
          "relations": [
            "policy"
          ]
        },
        {
          "name": "task",
          "docs": [
            "The genuine Task supplies the participants for the conflict check."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "task.creator",
                "account": "task"
              },
              {
                "kind": "account",
                "path": "task.taskId",
                "account": "task"
              }
            ]
          },
          "relations": [
            "dispute"
          ]
        },
        {
          "name": "config",
          "docs": [
            "The genuine configuration identifies the current verifier for conflict checking."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "policy",
          "docs": [
            "Only the reviewer chosen by the admin can record a decision."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101,
                  95,
                  112,
                  111,
                  108,
                  105,
                  99,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "dispute",
          "docs": [
            "The decision attaches only to this dispute and will be consumed for its own task."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107,
                  95,
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "task"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "expectedHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "approved",
          "type": "bool"
        },
        {
          "name": "reasoningHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "initializeConfig",
      "docs": [
        "Create the singleton `Config`. Run once per deployment.",
        "",
        "The signer must be the program's upgrade authority - see the instruction",
        "for why anything weaker loses the protocol to whoever calls this first."
      ],
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "The admin. Signs, and pays the rent for the Config account.",
            "",
            "`mut` because lamports leave this account to fund the new one. `Signer`",
            "means the transaction is invalid unless this key actually signed it. On",
            "its own that is not enough - see `program_data` below, which is what ties",
            "this signer to the person who deployed the program."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "The Config PDA at seeds `[b\"config\"]`.",
            "",
            "`init` prevents this from running twice: creating an account that already",
            "exists fails at the system-program level, so the config cannot be",
            "re-initialized to install a different verifier authority. `seeds` + `bump`",
            "mean the address is derived by the program, not chosen by the caller, so",
            "there is exactly one config account and its address is fixed forever.",
            "`space` is 8 bytes of Anchor discriminator plus the derived struct size."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "program",
          "docs": [
            "This program, used only to find its ProgramData account.",
            "",
            "`Program<'info, Rubric>` makes Anchor check that the account really is",
            "this program, so a caller cannot point it at some other program whose",
            "upgrade authority they happen to hold."
          ],
          "address": "F2Uo5JUfGQtho8s9ZbwcpWBd8iJ4XvBqamUaqdjcrRxz"
        },
        {
          "name": "programData",
          "docs": [
            "The program's ProgramData account, which records who may upgrade it.",
            "",
            "THE CHECK THAT CLOSES THE INIT RACE: the signer must be the program's",
            "upgrade authority. Only the deployer holds that key, so nobody can",
            "front-run the operator's initialization transaction.",
            "",
            "Consequence worth knowing: if the program is ever made immutable (upgrade",
            "authority set to None) BEFORE the config is initialized, this instruction",
            "becomes uncallable and the deployment is dead. Initialize first, then make",
            "it immutable."
          ]
        },
        {
          "name": "systemProgram",
          "docs": [
            "Required by `init` to actually allocate the account. Anchor checks that",
            "the address really is the system program, so a fake one cannot be passed."
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "verifierAuthority",
          "type": "pubkey"
        },
        {
          "name": "bountyMint",
          "type": "pubkey"
        },
        {
          "name": "feeBps",
          "type": "u16"
        },
        {
          "name": "feeDestination",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "initializeDisputePolicy",
      "discriminator": [
        157,
        192,
        171,
        15,
        17,
        125,
        195,
        62
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "The original Config admin signs and funds the reviewer policy."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "docs": [
            "One genuine Config fixes who may appoint a dispute reviewer."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "policy",
          "docs": [
            "A singleton policy allows the new instruction without reallocating Config."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101,
                  95,
                  112,
                  111,
                  108,
                  105,
                  99,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "docs": [
            "The system program creates the policy account."
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "reviewer",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "initializeLimits",
      "docs": [
        "Create the singleton `Limits` account (the bounty cap and the pause switch).",
        "Admin only, once per deployment, after `initialize_config`.",
        "",
        "`create_task` requires this account, so a deployment upgraded to this",
        "program takes no new tasks until it has been run."
      ],
      "discriminator": [
        223,
        198,
        167,
        252,
        152,
        210,
        10,
        159
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "Must be the admin recorded in Config. Signs, and pays the rent for the new",
            "account.",
            "",
            "`mut` because lamports leave this account to fund `limits`. `Signer`",
            "proves this key authorised the transaction; the `has_one` on `config`",
            "below proves it is the RIGHT key."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "docs": [
            "The singleton Config, read only to check who the admin is.",
            "",
            "`seeds` + `bump = config.bump` re-derive the one legitimate config address",
            "so a look-alike (naming the attacker as admin) cannot be substituted.",
            "`has_one = admin` requires `config.admin == admin.key()`: this is the check",
            "that stops a stranger setting the protocol's limits."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "limits",
          "docs": [
            "The Limits PDA at seeds `[b\"limits\"]`.",
            "",
            "`init` means this can only ever succeed once: creating an account that",
            "already exists fails at the system-program level, so the limits cannot be",
            "re-initialised to quietly reset the cap or un-pause the protocol. `seeds`",
            "+ `bump` mean the address is derived by the program, not chosen by the",
            "caller, so there is exactly one and `create_task` can find it. `space` is",
            "8 bytes of Anchor discriminator plus the derived struct size."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  109,
                  105,
                  116,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "docs": [
            "Required by `init` to allocate the account. Anchor checks the address really",
            "is the system program, so a fake one cannot be passed."
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "maxBounty",
          "type": "u64"
        }
      ]
    },
    {
      "name": "openDispute",
      "discriminator": [
        137,
        25,
        99,
        119,
        23,
        223,
        161,
        42
      ],
      "accounts": [
        {
          "name": "participant",
          "docs": [
            "The poster or recorded worker signs the public evidence and funds the record."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "task",
          "docs": [
            "The canonical Task is the only settlement this instruction pauses."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "task.creator",
                "account": "task"
              },
              {
                "kind": "account",
                "path": "task.taskId",
                "account": "task"
              }
            ]
          }
        },
        {
          "name": "config",
          "docs": [
            "The genuine configuration identifies the current verifier."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "policy",
          "docs": [
            "The admin must have enabled a reviewer before a task may be paused."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101,
                  95,
                  112,
                  111,
                  108,
                  105,
                  99,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "dispute",
          "docs": [
            "Initialization limits each task to one dispute, even under concurrent requests."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107,
                  95,
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "task"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "docs": [
            "The system program initializes the dispute account."
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "reason",
          "type": "string"
        },
        {
          "name": "evidence",
          "type": "string"
        }
      ]
    },
    {
      "name": "reclaimExpired",
      "docs": [
        "Take back a bounty nobody resolved. The poster signs.",
        "",
        "`Open` past the deadline, or `Submitted` past the deadline plus the",
        "verdict grace period. Never a terminal task."
      ],
      "discriminator": [
        125,
        185,
        48,
        75,
        0,
        71,
        93,
        98
      ],
      "accounts": [
        {
          "name": "creator",
          "docs": [
            "The poster. Must be the creator recorded on the task - enforced by",
            "`has_one = creator` below, so a stranger cannot reclaim someone else's",
            "expired bounty into their own wallet."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "task"
          ]
        },
        {
          "name": "task",
          "docs": [
            "The expired task.",
            "",
            "Re-derived from its seeds with the stored bump so it is provably one of",
            "ours. `has_one = creator` ties it to the signer above."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "task.creator",
                "account": "task"
              },
              {
                "kind": "account",
                "path": "task.taskId",
                "account": "task"
              }
            ]
          }
        },
        {
          "name": "mint",
          "docs": [
            "Pinned to the mint recorded at creation, so the refund is denominated in",
            "the token that was actually escrowed."
          ]
        },
        {
          "name": "escrow",
          "docs": [
            "THE ESCROW. Derived from (task, mint), never accepted from the caller, so",
            "this instruction provably drains the task's own escrow and nothing else."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "task"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "creatorTokenAccount",
          "docs": [
            "Where the refund lands. Derived as the canonical ATA for (creator, mint),",
            "so the poster cannot redirect it and nobody can redirect it for them."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram",
          "docs": [
            "Anchor verifies this is the genuine SPL Token program."
          ],
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "reviseDisputedWork",
      "discriminator": [
        152,
        134,
        36,
        159,
        198,
        214,
        136,
        255
      ],
      "accounts": [
        {
          "name": "worker",
          "docs": [
            "Only the wallet that committed the original work can publish a revision."
          ],
          "signer": true
        },
        {
          "name": "task",
          "docs": [
            "The genuine Task pins the original worker and sealed rubric."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "task.creator",
                "account": "task"
              },
              {
                "kind": "account",
                "path": "task.taskId",
                "account": "task"
              }
            ]
          },
          "relations": [
            "dispute"
          ]
        },
        {
          "name": "dispute",
          "docs": [
            "The revision is appended to this task's dispute, leaving its original submission intact."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107,
                  95,
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "task"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "revisionHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "sealMilestonePlan",
      "docs": [
        "Seal the schedule of two funded tasks without pooling their escrows."
      ],
      "discriminator": [
        231,
        118,
        177,
        144,
        204,
        0,
        67,
        10
      ],
      "accounts": [
        {
          "name": "creator",
          "docs": [
            "The original poster of both tasks signs and pays for the plan records."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "The singleton config fixes the mint shared by both milestones."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "plan",
          "docs": [
            "Only the poster can create this plan ID. Initialization prevents its",
            "immutable schedule from being overwritten by a later transaction."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  105,
                  108,
                  101,
                  115,
                  116,
                  111,
                  110,
                  101,
                  95,
                  112,
                  108,
                  97,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "arg",
                "path": "planId"
              }
            ]
          }
        },
        {
          "name": "firstTask",
          "docs": [
            "The first canonical Task belongs to the signer and uses the configured mint."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "account",
                "path": "firstTask.taskId",
                "account": "task"
              }
            ]
          }
        },
        {
          "name": "firstEscrow",
          "docs": [
            "The first escrow is the actual associated token account for this Task and mint."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "firstTask"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "config.bountyMint",
                "account": "config"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "firstMember",
          "docs": [
            "Each Task's membership address is unique, even across different plans."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  105,
                  108,
                  101,
                  115,
                  116,
                  111,
                  110,
                  101,
                  95,
                  109,
                  101,
                  109,
                  98,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "firstTask"
              }
            ]
          }
        },
        {
          "name": "secondTask",
          "docs": [
            "The second Task has the same ownership and mint requirements and must",
            "be distinct so the same escrow is never counted twice."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "account",
                "path": "secondTask.taskId",
                "account": "task"
              }
            ]
          }
        },
        {
          "name": "secondEscrow",
          "docs": [
            "The second escrow must also be the Task's canonical associated token account."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "secondTask"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "config.bountyMint",
                "account": "config"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "secondMember",
          "docs": [
            "An existing membership cannot be reassigned, so concurrent plans cannot",
            "claim the same funded Task. Only one transaction can initialize this PDA."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  105,
                  108,
                  101,
                  115,
                  116,
                  111,
                  110,
                  101,
                  95,
                  109,
                  101,
                  109,
                  98,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "secondTask"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "docs": [
            "The system program initializes the plan and the two membership PDAs."
          ],
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "planId",
          "type": "u64"
        },
        {
          "name": "milestones",
          "type": {
            "array": [
              {
                "defined": {
                  "name": "milestoneTerms"
                }
              },
              2
            ]
          }
        }
      ]
    },
    {
      "name": "setFeeDestination",
      "docs": [
        "Point the protocol fee at a different wallet. Admin only.",
        "",
        "Exists because the fee destination was immutable and the asset it is paid",
        "in is freezable: one frozen fee account would revert every approval, and the",
        "only remedy was redeploying under a new program id."
      ],
      "discriminator": [
        73,
        250,
        134,
        131,
        222,
        211,
        154,
        78
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "Must be the admin recorded in Config.",
            "",
            "`Signer` proves this key authorised the transaction. The `has_one`",
            "constraint on `config` below proves it is the RIGHT key. Both are needed: a",
            "signature from the wrong key, or the right key without a signature, both",
            "fail."
          ],
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "docs": [
            "The singleton Config.",
            "",
            "`seeds` + `bump = config.bump` re-derive the one legitimate config address",
            "and reject any look-alike account. `has_one = admin` requires",
            "`config.admin == admin.key()`, so a stranger who signs cannot redirect the",
            "protocol's fees - this is the check that makes the instruction safe.",
            "`mut` because the destination is written."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "newFeeDestination",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "setMaxBounty",
      "docs": [
        "Change the bounty cap for NEW tasks. Admin only. Never above the",
        "compile-time `ABSOLUTE_MAX_BOUNTY`; tasks that already exist are unaffected."
      ],
      "discriminator": [
        49,
        201,
        78,
        222,
        162,
        87,
        144,
        65
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "Must be the admin recorded in Config.",
            "",
            "`Signer` proves this key authorised the transaction; the `has_one` on",
            "`config` below proves it is the RIGHT key. Both are needed."
          ],
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "docs": [
            "The singleton Config, read only to check who the admin is.",
            "",
            "`seeds` + `bump = config.bump` re-derive the one legitimate config address",
            "and reject a look-alike. `has_one = admin` requires",
            "`config.admin == admin.key()`, so a stranger who signs cannot change the",
            "limits - this is the check that makes both instructions safe."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "limits",
          "docs": [
            "The singleton Limits being changed.",
            "",
            "Re-derived from its seeds with the stored bump, so it is provably the one",
            "account `create_task` reads and not a look-alike. `mut` because a field is",
            "written."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  109,
                  105,
                  116,
                  115
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "maxBounty",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setPaused",
      "docs": [
        "Pause or resume NEW tasks. Admin only. The emergency brake: it stops",
        "deposits and nothing else, so it can never trap money already in escrow."
      ],
      "discriminator": [
        91,
        60,
        125,
        192,
        176,
        225,
        166,
        218
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "Must be the admin recorded in Config.",
            "",
            "`Signer` proves this key authorised the transaction; the `has_one` on",
            "`config` below proves it is the RIGHT key. Both are needed."
          ],
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "docs": [
            "The singleton Config, read only to check who the admin is.",
            "",
            "`seeds` + `bump = config.bump` re-derive the one legitimate config address",
            "and reject a look-alike. `has_one = admin` requires",
            "`config.admin == admin.key()`, so a stranger who signs cannot change the",
            "limits - this is the check that makes both instructions safe."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "limits",
          "docs": [
            "The singleton Limits being changed.",
            "",
            "Re-derived from its seeds with the stored bump, so it is provably the one",
            "account `create_task` reads and not a look-alike. `mut` because a field is",
            "written."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  109,
                  105,
                  116,
                  115
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        }
      ]
    },
    {
      "name": "setVerifierAuthority",
      "docs": [
        "Rotate the verifier authority. Admin only.",
        "",
        "Exists because the verifier key is a single point of failure in the MVP:",
        "if it leaks, the admin must be able to cut it off without redeploying."
      ],
      "discriminator": [
        249,
        38,
        8,
        243,
        167,
        92,
        97,
        245
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "Must be the admin recorded in Config.",
            "",
            "`Signer` proves the key authorized this transaction. The `has_one`",
            "constraint on `config` below is what proves it is the *right* key."
          ],
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "docs": [
            "The singleton Config.",
            "",
            "`seeds` + `bump = config.bump` re-derive the one legitimate config address",
            "and reject any substitute account. `has_one = admin` requires",
            "`config.admin == admin.key()`, so a stranger who signs cannot rotate the",
            "verifier - this is the check that makes the instruction safe."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "newVerifierAuthority",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "settleDispute",
      "discriminator": [
        155,
        147,
        5,
        44,
        20,
        204,
        146,
        43
      ],
      "accounts": [
        {
          "name": "settlement",
          "accounts": [
            {
              "name": "verifier",
              "docs": [
                "The verifier. Must be exactly `config.verifier_authority`.",
                "",
                "`Signer` proves this key authorized the transaction; the `constraint` on",
                "`config` below proves it is the right key. Both are required: a signature",
                "from the wrong key, or the right key without a signature, both fail."
              ],
              "signer": true
            },
            {
              "name": "config",
              "docs": [
                "The singleton Config, re-derived from its seeds so a look-alike config",
                "(with the attacker's key as verifier_authority) cannot be substituted.",
                "",
                "THE CHECK THAT MATTERS: `config.verifier_authority == verifier.key()`.",
                "Nothing else in this program can release escrow, and this line is what",
                "stops anyone else from doing it. If this constraint is ever removed or",
                "weakened, any wallet on Solana can drain every open task."
              ],
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      99,
                      111,
                      110,
                      102,
                      105,
                      103
                    ]
                  }
                ]
              }
            },
            {
              "name": "task",
              "docs": [
                "The task being ruled on.",
                "",
                "Re-derived from its seeds with the stored bump, so it is provably a Task",
                "this program created. `has_one = creator` requires the `creator` account",
                "passed below to be the poster recorded at creation - that is what stops a",
                "refund from being routed to an attacker's wallet."
              ],
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "const",
                    "value": [
                      116,
                      97,
                      115,
                      107
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "task.creator",
                    "account": "task"
                  },
                  {
                    "kind": "account",
                    "path": "task.taskId",
                    "account": "task"
                  }
                ]
              }
            },
            {
              "name": "mint",
              "docs": [
                "The mint recorded on the task.",
                "",
                "Pinned with `address = task.mint`. Without this, a caller could pass a",
                "worthless mint they control, and every token account below would be",
                "derived for that mint instead - paying the worker in fake tokens while the",
                "real USDC stayed in escrow."
              ]
            },
            {
              "name": "escrow",
              "docs": [
                "THE ESCROW. Derived from (task, mint), never accepted from the caller.",
                "",
                "This is the account being drained, so its derivation is what guarantees we",
                "are draining the right one. Its authority is the Task PDA, so only this",
                "program can sign for it."
              ],
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "account",
                    "path": "task"
                  },
                  {
                    "kind": "const",
                    "value": [
                      6,
                      221,
                      246,
                      225,
                      215,
                      101,
                      161,
                      147,
                      217,
                      203,
                      225,
                      70,
                      206,
                      235,
                      121,
                      172,
                      28,
                      180,
                      133,
                      237,
                      95,
                      91,
                      55,
                      145,
                      58,
                      140,
                      245,
                      133,
                      126,
                      255,
                      0,
                      169
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "mint"
                  }
                ],
                "program": {
                  "kind": "const",
                  "value": [
                    140,
                    151,
                    37,
                    143,
                    78,
                    36,
                    137,
                    241,
                    187,
                    61,
                    16,
                    41,
                    20,
                    142,
                    13,
                    131,
                    11,
                    90,
                    19,
                    153,
                    218,
                    255,
                    16,
                    132,
                    4,
                    142,
                    123,
                    216,
                    219,
                    233,
                    248,
                    89
                  ]
                }
              }
            },
            {
              "name": "worker",
              "docs": [
                "worker's token account is derived from. It is pinned to the worker",
                "recorded on the task at `submit_work` time by the `constraint` below, so",
                "the payout cannot be redirected to anyone else."
              ]
            },
            {
              "name": "workerTokenAccount",
              "docs": [
                "Where an approved payout goes.",
                "",
                "Derived as the canonical ATA for (worker, mint). `submit_work` already",
                "required this account to exist, so an approval cannot fail here and strand",
                "the task in `Submitted`.",
                "",
                "`dup` is required because Anchor 1.0 rejects two mutable `Account` fields",
                "that resolve to the same address. That collision is legitimate here: a",
                "poster is allowed to do their own task, in which case this account and",
                "`creator_token_account` are the same one. Without `dup` those tasks would",
                "be permanently unsettleable. It is safe because nothing below re-reads a",
                "cached balance after a transfer - every amount is computed up front."
              ],
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "account",
                    "path": "worker"
                  },
                  {
                    "kind": "const",
                    "value": [
                      6,
                      221,
                      246,
                      225,
                      215,
                      101,
                      161,
                      147,
                      217,
                      203,
                      225,
                      70,
                      206,
                      235,
                      121,
                      172,
                      28,
                      180,
                      133,
                      237,
                      95,
                      91,
                      55,
                      145,
                      58,
                      140,
                      245,
                      133,
                      126,
                      255,
                      0,
                      169
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "mint"
                  }
                ],
                "program": {
                  "kind": "const",
                  "value": [
                    140,
                    151,
                    37,
                    143,
                    78,
                    36,
                    137,
                    241,
                    187,
                    61,
                    16,
                    41,
                    20,
                    142,
                    13,
                    131,
                    11,
                    90,
                    19,
                    153,
                    218,
                    255,
                    16,
                    132,
                    4,
                    142,
                    123,
                    216,
                    219,
                    233,
                    248,
                    89
                  ]
                }
              }
            },
            {
              "name": "creator",
              "docs": [
                "to `task.creator` by the `has_one = creator` constraint on the task",
                "account above.",
                "",
                "`mut` is REQUIRED, and not for the reason it usually is: this account",
                "receives the escrow token account's rent lamports when the escrow is",
                "closed at the end of this instruction. An account whose lamports change",
                "must be writable, and without `mut` Anchor marks it read-only in the",
                "account metas, so the close would fail and every settlement would revert."
              ],
              "writable": true,
              "relations": [
                "task"
              ]
            },
            {
              "name": "creatorTokenAccount",
              "docs": [
                "Where a rejected bounty is refunded, and where the escrow account's rent",
                "goes when it is closed (the creator paid that rent at creation).",
                "",
                "`dup` for the same reason as the worker account above: creator, worker and",
                "fee destination are three roles that a single wallet may legitimately hold."
              ],
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "account",
                    "path": "creator"
                  },
                  {
                    "kind": "const",
                    "value": [
                      6,
                      221,
                      246,
                      225,
                      215,
                      101,
                      161,
                      147,
                      217,
                      203,
                      225,
                      70,
                      206,
                      235,
                      121,
                      172,
                      28,
                      180,
                      133,
                      237,
                      95,
                      91,
                      55,
                      145,
                      58,
                      140,
                      245,
                      133,
                      126,
                      255,
                      0,
                      169
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "mint"
                  }
                ],
                "program": {
                  "kind": "const",
                  "value": [
                    140,
                    151,
                    37,
                    143,
                    78,
                    36,
                    137,
                    241,
                    187,
                    61,
                    16,
                    41,
                    20,
                    142,
                    13,
                    131,
                    11,
                    90,
                    19,
                    153,
                    218,
                    255,
                    16,
                    132,
                    4,
                    142,
                    123,
                    216,
                    219,
                    233,
                    248,
                    89
                  ]
                }
              }
            },
            {
              "name": "feeDestination",
              "docs": [
                "derived from. Pinned to `config.fee_destination` so fees cannot be",
                "diverted, not even by the verifier."
              ]
            },
            {
              "name": "feeDestinationTokenAccount",
              "docs": [
                "Where the protocol fee goes on an approval. Derived from",
                "(config.fee_destination, mint). Must already exist - the admin creates it",
                "once when setting up the protocol.",
                "",
                "`dup` because the fee destination may be the same wallet as the poster or",
                "the worker, especially in local tests."
              ],
              "writable": true,
              "pda": {
                "seeds": [
                  {
                    "kind": "account",
                    "path": "feeDestination"
                  },
                  {
                    "kind": "const",
                    "value": [
                      6,
                      221,
                      246,
                      225,
                      215,
                      101,
                      161,
                      147,
                      217,
                      203,
                      225,
                      70,
                      206,
                      235,
                      121,
                      172,
                      28,
                      180,
                      133,
                      237,
                      95,
                      91,
                      55,
                      145,
                      58,
                      140,
                      245,
                      133,
                      126,
                      255,
                      0,
                      169
                    ]
                  },
                  {
                    "kind": "account",
                    "path": "mint"
                  }
                ],
                "program": {
                  "kind": "const",
                  "value": [
                    140,
                    151,
                    37,
                    143,
                    78,
                    36,
                    137,
                    241,
                    187,
                    61,
                    16,
                    41,
                    20,
                    142,
                    13,
                    131,
                    11,
                    90,
                    19,
                    153,
                    218,
                    255,
                    16,
                    132,
                    4,
                    142,
                    123,
                    216,
                    219,
                    233,
                    248,
                    89
                  ]
                }
              }
            },
            {
              "name": "tokenProgram",
              "docs": [
                "Anchor verifies this is the genuine SPL Token program, so a counterfeit",
                "program cannot be passed to fake the transfers."
              ],
              "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
            }
          ]
        },
        {
          "name": "dispute",
          "docs": [
            "Only the dispute for the task being paid can supply the signed decision."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107,
                  95,
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "settlement.task",
                "account": "submitVerdict"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "submitVerdict",
      "docs": [
        "Rule on a submission and settle the escrow. ONLY the verifier authority",
        "may sign this. It is the single most security-critical instruction here."
      ],
      "discriminator": [
        138,
        102,
        56,
        22,
        229,
        130,
        105,
        118
      ],
      "accounts": [
        {
          "name": "verifier",
          "docs": [
            "The verifier. Must be exactly `config.verifier_authority`.",
            "",
            "`Signer` proves this key authorized the transaction; the `constraint` on",
            "`config` below proves it is the right key. Both are required: a signature",
            "from the wrong key, or the right key without a signature, both fail."
          ],
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "The singleton Config, re-derived from its seeds so a look-alike config",
            "(with the attacker's key as verifier_authority) cannot be substituted.",
            "",
            "THE CHECK THAT MATTERS: `config.verifier_authority == verifier.key()`.",
            "Nothing else in this program can release escrow, and this line is what",
            "stops anyone else from doing it. If this constraint is ever removed or",
            "weakened, any wallet on Solana can drain every open task."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "task",
          "docs": [
            "The task being ruled on.",
            "",
            "Re-derived from its seeds with the stored bump, so it is provably a Task",
            "this program created. `has_one = creator` requires the `creator` account",
            "passed below to be the poster recorded at creation - that is what stops a",
            "refund from being routed to an attacker's wallet."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "task.creator",
                "account": "task"
              },
              {
                "kind": "account",
                "path": "task.taskId",
                "account": "task"
              }
            ]
          }
        },
        {
          "name": "mint",
          "docs": [
            "The mint recorded on the task.",
            "",
            "Pinned with `address = task.mint`. Without this, a caller could pass a",
            "worthless mint they control, and every token account below would be",
            "derived for that mint instead - paying the worker in fake tokens while the",
            "real USDC stayed in escrow."
          ]
        },
        {
          "name": "escrow",
          "docs": [
            "THE ESCROW. Derived from (task, mint), never accepted from the caller.",
            "",
            "This is the account being drained, so its derivation is what guarantees we",
            "are draining the right one. Its authority is the Task PDA, so only this",
            "program can sign for it."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "task"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "worker",
          "docs": [
            "worker's token account is derived from. It is pinned to the worker",
            "recorded on the task at `submit_work` time by the `constraint` below, so",
            "the payout cannot be redirected to anyone else."
          ]
        },
        {
          "name": "workerTokenAccount",
          "docs": [
            "Where an approved payout goes.",
            "",
            "Derived as the canonical ATA for (worker, mint). `submit_work` already",
            "required this account to exist, so an approval cannot fail here and strand",
            "the task in `Submitted`.",
            "",
            "`dup` is required because Anchor 1.0 rejects two mutable `Account` fields",
            "that resolve to the same address. That collision is legitimate here: a",
            "poster is allowed to do their own task, in which case this account and",
            "`creator_token_account` are the same one. Without `dup` those tasks would",
            "be permanently unsettleable. It is safe because nothing below re-reads a",
            "cached balance after a transfer - every amount is computed up front."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "worker"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "creator",
          "docs": [
            "to `task.creator` by the `has_one = creator` constraint on the task",
            "account above.",
            "",
            "`mut` is REQUIRED, and not for the reason it usually is: this account",
            "receives the escrow token account's rent lamports when the escrow is",
            "closed at the end of this instruction. An account whose lamports change",
            "must be writable, and without `mut` Anchor marks it read-only in the",
            "account metas, so the close would fail and every settlement would revert."
          ],
          "writable": true,
          "relations": [
            "task"
          ]
        },
        {
          "name": "creatorTokenAccount",
          "docs": [
            "Where a rejected bounty is refunded, and where the escrow account's rent",
            "goes when it is closed (the creator paid that rent at creation).",
            "",
            "`dup` for the same reason as the worker account above: creator, worker and",
            "fee destination are three roles that a single wallet may legitimately hold."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "creator"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "feeDestination",
          "docs": [
            "derived from. Pinned to `config.fee_destination` so fees cannot be",
            "diverted, not even by the verifier."
          ]
        },
        {
          "name": "feeDestinationTokenAccount",
          "docs": [
            "Where the protocol fee goes on an approval. Derived from",
            "(config.fee_destination, mint). Must already exist - the admin creates it",
            "once when setting up the protocol.",
            "",
            "`dup` because the fee destination may be the same wallet as the poster or",
            "the worker, especially in local tests."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "feeDestination"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram",
          "docs": [
            "Anchor verifies this is the genuine SPL Token program, so a counterfeit",
            "program cannot be passed to fake the transfers."
          ],
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "approved",
          "type": "bool"
        },
        {
          "name": "confidence",
          "type": "u8"
        },
        {
          "name": "reasoningHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "submitWork",
      "docs": [
        "Claim a task by submitting work. The worker signs."
      ],
      "discriminator": [
        158,
        80,
        101,
        51,
        114,
        130,
        101,
        253
      ],
      "accounts": [
        {
          "name": "worker",
          "docs": [
            "The worker. Whoever signs this becomes the payee if the verdict approves,",
            "so the signature is what binds the payout address."
          ],
          "signer": true
        },
        {
          "name": "task",
          "docs": [
            "The task being claimed.",
            "",
            "Re-derived from `[b\"task\", task.creator, task.task_id]` with the stored",
            "bump. This proves the account really is a Task this program created, and",
            "not a look-alike account an attacker crafted with a state field set to",
            "`Open` and a bounty they do not own."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  115,
                  107
                ]
              },
              {
                "kind": "account",
                "path": "task.creator",
                "account": "task"
              },
              {
                "kind": "account",
                "path": "task.taskId",
                "account": "task"
              }
            ]
          }
        },
        {
          "name": "mint",
          "docs": [
            "The mint the task was funded in.",
            "",
            "`address = task.mint` pins it to the mint recorded at creation, so the",
            "worker token account checked below is checked against the right token."
          ]
        },
        {
          "name": "workerTokenAccount",
          "docs": [
            "The worker's USDC account, checked to exist here for a liveness reason.",
            "",
            "`submit_verdict` has to pay this exact account. If the worker had no token",
            "account at verdict time, the payout transfer would fail and the task would",
            "be stuck in `Submitted` forever with the money trapped - there is no",
            "reclaim path out of `Submitted`. Requiring the account up front makes that",
            "failure impossible to reach by accident.",
            "",
            "The `associated_token::*` constraints derive the canonical ATA for",
            "(worker, mint), so the worker cannot nominate somebody else's account."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "worker"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        }
      ],
      "args": [
        {
          "name": "submissionHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "disputePolicy",
      "discriminator": [
        171,
        77,
        75,
        202,
        7,
        32,
        207,
        237
      ]
    },
    {
      "name": "limits",
      "discriminator": [
        242,
        54,
        149,
        118,
        118,
        25,
        185,
        129
      ]
    },
    {
      "name": "milestoneMember",
      "discriminator": [
        97,
        169,
        22,
        13,
        60,
        158,
        70,
        30
      ]
    },
    {
      "name": "milestonePlan",
      "discriminator": [
        148,
        177,
        19,
        251,
        143,
        101,
        40,
        156
      ]
    },
    {
      "name": "task",
      "discriminator": [
        79,
        34,
        229,
        55,
        88,
        90,
        55,
        84
      ]
    },
    {
      "name": "taskDispute",
      "discriminator": [
        252,
        183,
        35,
        11,
        203,
        129,
        114,
        132
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "feeTooHigh",
      "msg": "Fee is above the 10% ceiling (1000 basis points)."
    },
    {
      "code": 6001,
      "name": "amountZero",
      "msg": "Bounty amount must be greater than zero."
    },
    {
      "code": 6002,
      "name": "amountTooLarge",
      "msg": "Bounty amount is above the MVP maximum."
    },
    {
      "code": 6003,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow while computing amounts."
    },
    {
      "code": 6004,
      "name": "escrowUnderfunded",
      "msg": "Escrow balance is lower than the recorded bounty."
    },
    {
      "code": 6005,
      "name": "deadlineInPast",
      "msg": "Deadline must be in the future."
    },
    {
      "code": 6006,
      "name": "deadlineTooFar",
      "msg": "Deadline is further out than the maximum allowed work window."
    },
    {
      "code": 6007,
      "name": "deadlinePassed",
      "msg": "The deadline for this task has already passed."
    },
    {
      "code": 6008,
      "name": "deadlineNotPassed",
      "msg": "The deadline has not passed yet."
    },
    {
      "code": 6009,
      "name": "invalidState",
      "msg": "Task is not in the required state for this instruction."
    },
    {
      "code": 6010,
      "name": "notVerifierAuthority",
      "msg": "Signer is not the configured verifier authority."
    },
    {
      "code": 6011,
      "name": "notAdmin",
      "msg": "Signer is not the config admin."
    },
    {
      "code": 6012,
      "name": "workerMismatch",
      "msg": "Destination token account does not belong to the recorded worker."
    },
    {
      "code": 6013,
      "name": "creatorMismatch",
      "msg": "Account is not the creator recorded on the task."
    },
    {
      "code": 6014,
      "name": "missingWorker",
      "msg": "Task has no recorded worker."
    },
    {
      "code": 6015,
      "name": "confidenceOutOfRange",
      "msg": "Confidence must be between 0 and 100."
    },
    {
      "code": 6016,
      "name": "emptyHash",
      "msg": "Hash must not be all zeroes."
    },
    {
      "code": 6017,
      "name": "mintMismatch",
      "msg": "Mint does not match the mint recorded on the task."
    },
    {
      "code": 6018,
      "name": "feeDestinationMismatch",
      "msg": "Fee destination does not match the configured fee destination."
    },
    {
      "code": 6019,
      "name": "invalidFeeDestination",
      "msg": "The fee destination must be a real account, not the all-zero key."
    },
    {
      "code": 6020,
      "name": "protocolPaused",
      "msg": "New tasks are paused."
    },
    {
      "code": 6021,
      "name": "limitOutOfRange",
      "msg": "The limit must be above zero and no more than the hard ceiling."
    },
    {
      "code": 6022,
      "name": "duplicateMilestone",
      "msg": "A milestone plan must contain two different tasks."
    },
    {
      "code": 6023,
      "name": "milestoneTermsMismatch",
      "msg": "The funded task does not match the signed milestone terms."
    },
    {
      "code": 6024,
      "name": "notDisputeParticipant",
      "msg": "Only the recorded poster or worker can open this dispute."
    },
    {
      "code": 6025,
      "name": "disputeWindowClosed",
      "msg": "The dispute window has closed."
    },
    {
      "code": 6026,
      "name": "invalidDisputeReason",
      "msg": "The reason must contain 1 to 240 UTF-8 bytes."
    },
    {
      "code": 6027,
      "name": "invalidDisputeEvidence",
      "msg": "The public dispute evidence must contain 1 to 320 UTF-8 bytes."
    },
    {
      "code": 6028,
      "name": "disputeReviewerConflict",
      "msg": "The configured reviewer must be independent of the participants and verifier."
    },
    {
      "code": 6029,
      "name": "notDisputeReviewer",
      "msg": "Only the configured dispute reviewer can sign the decision."
    },
    {
      "code": 6030,
      "name": "disputeSubmissionChanged",
      "msg": "The disputed submission changed. Review the current submission hash."
    },
    {
      "code": 6031,
      "name": "duplicateSubmission",
      "msg": "The revision must differ from the original submission."
    }
  ],
  "types": [
    {
      "name": "config",
      "docs": [
        "Singleton protocol configuration.",
        "",
        "PDA seeds: `[b\"config\"]` - there is exactly one, and its address is fixed for",
        "the life of the program."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "docs": [
              "May rotate `verifier_authority`, change `fee_destination`, and set the",
              "`Limits`. It can never touch a task, move escrowed money, or change",
              "`fee_bps` or `bounty_mint`. There is NO instruction that rotates the admin",
              "itself, so this is chosen once at initialisation - make it a multisig."
            ],
            "type": "pubkey"
          },
          {
            "name": "verifierAuthority",
            "docs": [
              "The ONLY key permitted to call `submit_verdict`. This is the MVP's",
              "centralization point and it is documented as such in the README."
            ],
            "type": "pubkey"
          },
          {
            "name": "bountyMint",
            "docs": [
              "The ONE SPL mint this deployment escrows in (USDC).",
              "",
              "Without this, `create_task` accepted any mint the poster passed, which",
              "made the bounty cap meaningless: \"50_000_000 base units\" is 50 USDC at 6",
              "decimals but 50 million whole tokens against a 0-decimal mint the poster",
              "minted themselves. The cap is the blast-radius limit, so the mint it is",
              "denominated in has to be fixed too."
            ],
            "type": "pubkey"
          },
          {
            "name": "feeBps",
            "docs": [
              "Protocol fee in basis points (200 = 2%). Capped at `MAX_FEE_BPS`."
            ],
            "type": "u16"
          },
          {
            "name": "feeDestination",
            "docs": [
              "Wallet that owns the token account fees are paid into. The admin can",
              "change it (`set_fee_destination`), because the asset is freezable and a",
              "frozen fee account would otherwise revert every approval."
            ],
            "type": "pubkey"
          },
          {
            "name": "bump",
            "docs": [
              "Stored bump so we never have to re-derive it (and so we never trust a",
              "bump supplied by a caller)."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "disputeDecision",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "reviewer",
            "type": "pubkey"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "reasoningHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "decidedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "disputePolicy",
      "docs": [
        "Reviewer originally appointed by the protocol admin on the test deployment."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "reviewer",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "limits",
      "docs": [
        "Limits on NEW tasks, adjustable by the admin without redeploying.",
        "",
        "PDA seeds: `[b\"limits\"]` - exactly one, at a fixed address.",
        "",
        "This is its own account rather than more fields on `Config` for a practical",
        "reason: `Config` already exists on every deployed cluster, and adding fields",
        "would change its size and orphan it. A new account can be added to a running",
        "deployment with one admin call.",
        "",
        "WHAT THE LIMITS CAN AND CANNOT DO",
        "---------------------------------",
        "They govern `create_task` and nothing else. Neither can ever block",
        "`submit_work`, `submit_verdict` or `reclaim_expired`, so no setting here can",
        "trap money that is already in escrow.",
        "",
        "The cap bounds ONE task, not the protocol. Total exposure is the cap times the",
        "number of open tasks (docs/security-review.md, R-02), so it is a dial for",
        "launch caution, not a guarantee against a compromised verifier."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "maxBounty",
            "docs": [
              "The largest bounty `create_task` accepts, in the mint's base units.",
              "",
              "Always between 1 and `ABSOLUTE_MAX_BOUNTY`. The admin chooses the value;",
              "the ceiling is compiled in, so even a compromised admin key cannot make",
              "the cap unbounded - only a program upgrade can raise the ceiling."
            ],
            "type": "u64"
          },
          {
            "name": "paused",
            "docs": [
              "While true, `create_task` is refused. Existing tasks are unaffected."
            ],
            "type": "bool"
          },
          {
            "name": "bump",
            "docs": [
              "Stored canonical bump."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "milestoneMember",
      "docs": [
        "A permanent one-to-one link from an individual Task PDA to its plan."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "plan",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "milestonePlan",
      "docs": [
        "An immutable receipt for two independently funded task escrows. The Task",
        "accounts still own settlement and expiry. This account holds no tokens."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "planId",
            "type": "u64"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "totalBounty",
            "type": "u64"
          },
          {
            "name": "milestones",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "milestoneTerms"
                  }
                },
                2
              ]
            }
          }
        ]
      }
    },
    {
      "name": "milestoneTerms",
      "docs": [
        "The values the poster signs when linking a funded task to a plan."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "taskId",
            "type": "u64"
          },
          {
            "name": "rubricHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "bountyAmount",
            "type": "u64"
          },
          {
            "name": "deadline",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "task",
      "docs": [
        "One posted matter: the sealed criteria, the money, and the ruling.",
        "",
        "PDA seeds: `[b\"task\", creator.key(), task_id.to_le_bytes()]`",
        "",
        "Keying on the creator means two different posters can independently use",
        "`task_id = 1` without colliding, and a poster cannot squat on someone else's",
        "task id."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "creator",
            "docs": [
              "Who posted and funded this task. Receives the refund on rejection or",
              "expiry."
            ],
            "type": "pubkey"
          },
          {
            "name": "taskId",
            "docs": [
              "The caller-chosen id, part of the PDA seeds. Stored so clients can read",
              "it back off a fetched account without re-deriving."
            ],
            "type": "u64"
          },
          {
            "name": "worker",
            "docs": [
              "Set when work is submitted. Receives the payout on approval."
            ],
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "mint",
            "docs": [
              "The SPL mint the bounty is denominated in (USDC on devnet/mainnet).",
              "Recorded at creation so payout cannot be redirected to a different token."
            ],
            "type": "pubkey"
          },
          {
            "name": "rubricHash",
            "docs": [
              "SHA-256 of the canonical clause text. THE central commitment: written at",
              "creation, never mutated by any instruction in this program."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "submissionHash",
            "docs": [
              "SHA-256 of the submitted deliverable, set once on `submit_work`."
            ],
            "type": {
              "option": {
                "array": [
                  "u8",
                  32
                ]
              }
            }
          },
          {
            "name": "bountyAmount",
            "docs": [
              "Amount held in escrow, in the mint's base units."
            ],
            "type": "u64"
          },
          {
            "name": "deadline",
            "docs": [
              "Unix timestamp after which the creator may reclaim an unworked task."
            ],
            "type": "i64"
          },
          {
            "name": "state",
            "docs": [
              "Current lifecycle position. See `TaskState`."
            ],
            "type": {
              "defined": {
                "name": "taskState"
              }
            }
          },
          {
            "name": "verdict",
            "docs": [
              "The verifier's ruling, once one exists."
            ],
            "type": {
              "option": {
                "defined": {
                  "name": "verdictRecord"
                }
              }
            }
          },
          {
            "name": "bump",
            "docs": [
              "Stored bump for the task PDA. Used to sign escrow transfers as the PDA."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "taskDispute",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "task",
            "type": "pubkey"
          },
          {
            "name": "openedBy",
            "type": "pubkey"
          },
          {
            "name": "openedAt",
            "type": "i64"
          },
          {
            "name": "closesAt",
            "type": "i64"
          },
          {
            "name": "reason",
            "type": "string"
          },
          {
            "name": "evidence",
            "type": "string"
          },
          {
            "name": "originalHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "revisionHash",
            "type": {
              "option": {
                "array": [
                  "u8",
                  32
                ]
              }
            }
          },
          {
            "name": "decision",
            "type": {
              "option": {
                "defined": {
                  "name": "disputeDecision"
                }
              }
            }
          }
        ]
      }
    },
    {
      "name": "taskState",
      "docs": [
        "The lifecycle of a task.",
        "",
        "Legal transitions, and nothing else:",
        "",
        "```text",
        "submit_work            submit_verdict(approved)",
        "Open  ------------------>  Submitted -----------------------> Settled",
        "|                            |",
        "| reclaim_expired            | submit_verdict(!approved)",
        "v                            v",
        "Refunded  <---------------------+",
        "```",
        "",
        "`Settled` and `Refunded` are TERMINAL. No instruction in this program accepts",
        "a task in either state - every handler requires an explicit prior state, so",
        "there is no path that moves money out of a task twice."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "open"
          },
          {
            "name": "submitted"
          },
          {
            "name": "settled"
          },
          {
            "name": "refunded"
          },
          {
            "name": "disputed"
          }
        ]
      }
    },
    {
      "name": "verdictRecord",
      "docs": [
        "The verifier's ruling, recorded permanently on the task.",
        "",
        "`reasoning_hash` is a SHA-256 of the full JSON verdict (per-clause pass/fail",
        "and reasoning) that the off-chain judge produced. The chain stores the hash,",
        "not the prose - prose is expensive and the hash is enough to prove the public",
        "reasoning was not edited after the fact."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "approved",
            "docs": [
              "True if every sealed clause passed."
            ],
            "type": "bool"
          },
          {
            "name": "confidence",
            "docs": [
              "The judge's self-reported confidence, 0-100."
            ],
            "type": "u8"
          },
          {
            "name": "reasoningHash",
            "docs": [
              "SHA-256 of the canonical JSON verdict published off-chain."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "decidedAt",
            "docs": [
              "Unix timestamp of the ruling, taken from the on-chain clock."
            ],
            "type": "i64"
          }
        ]
      }
    }
  ]
};
