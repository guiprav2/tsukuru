// A friendly duel: read what he's about to do, and answer it. Best of three.
let moves = [
  { tell: 'He lifts his chin, and his sword with it, high over his head.', answer: 0 },
  { tell: "He crouches. “Behold! The Viper!” He's staring at your ankles.", answer: 1 },
  { tell: 'He winks at the crowd, and his feet point somewhere else entirely.', answer: 2 },
  { tell: "He roars, and his elbow goes up, up, up.", answer: 0 },
  { tell: 'He sweeps his cape aside, down low, very slowly.', answer: 1 },
  { tell: "He lunges! …But his weight is still on his back foot.", answer: 2 },
];

export default async event => {
  let s = event.detail;
  let who = 'roderic';
  if (s.flags.beat_roderic) return s.say(who, 'I let you win, you know. For the children.', 'There are no children here? …For the principle, then.');
  if (!s.flags.saw_roderic) await s.say(who, 'Halt! You stand before Sir Roderic the Unshaken! Slayer of the Beast of… of… somewhere far away!');
  s.set('saw_roderic');
  if (await s.choose(who, 'Will nobody in this village cross swords with me? In friendship?', ['Accept the duel', 'Decline']) !== 0) return s.say(who, 'Wise. Very wise. I am relieved. For you!');
  await s.say(null, 'Watch what he does, then answer it. Two out of three wins.');
  let won = 0, order = moves.toSorted(() => Math.random() - 0.5);
  for (let i = 0; i < 3 && won < 2 && i - won < 2; i++) {
    let pick = await s.choose(null, order[i].tell, ['Guard high', 'Jump', "Wait: it's a feint"]);
    if (pick === order[i].answer) {
      won++;
      s.sfx('clash');
      await s.say(null, ["Clang! His sword bounces off yours, and he looks at it as if it had betrayed him.", 'He sweeps the air where your feet were, and very nearly falls over.', 'You stand still. He strikes at nothing, twice, with great skill.'][pick]);
    } else {
      s.sfx('push');
      await s.say(null, 'Whack! You end up sitting in the sand. Somebody claps politely.');
    }
  }
  if (won < 2) return s.say(who, 'HA! Victory! Did everyone see that? You there, did you see? …Again, whenever you like, my boy!');
  s.set('beat_roderic');
  await s.say(null, 'A moth lands on his shoulder. Sir Roderic the Unshaken screams, and drops his sword.');
  await s.say(who, 'Well fought! I… have a cramp. Take this purse, and tell no one about the moth.');
  await s.earn(30);
};
