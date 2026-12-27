// Which game to play, among those in game/games.yaml: [{ label, game }], where game is the path of its config. It's a
// title like any other (core/tsu_title.js), with the games before the rest of its menu. With only one, it goes
// straight into that, and nobody sees it.
import Title from './tsu_title.js';

export default class Games extends Title {
  async enter() {
    if (!(await this.readGames())) return super.enter();
    // Not awaited: starting a game ends everything that's running, this one too.
    this.setTimeout(() => this.engine.actions.start(this.engine._home, this.games[0].game).catch(this.engine._fail));
    return d.el('div', { class: 'Games-screen bg-black' });
  }

  // Gives whether there's only one
  async readGames() {
    this.games = [].concat(await this.engine.games());
    return this.games.length === 1;
  }

  list(items) { return super.list(this.path_.length ? items : [...this.games, ...items]); }
}
